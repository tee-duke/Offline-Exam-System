import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Injectable,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import * as argon2 from 'argon2';
import type { Request, Response } from 'express';
import { AuditService } from '../../common/audit.service';
import { AllowPasswordChangeRequired } from '../../common/decorators/allow-password-change.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { PrismaService } from '../../database/prisma.service';
import type { Principal } from './auth.types';
import { normalizeRegistrationNumber } from '../students/student.utils';

export { AuthGuard } from '../../common/guards/auth.guard';
export type { Principal } from './auth.types';

const COOKIE_NAME = 'access_token';
const RATE_LIMIT_WINDOW_MS = 5 * 60_000;

export class AdminLoginDto {
  @ApiProperty({ example: 'admin' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  username!: string;

  @ApiProperty({ format: 'password', minLength: 1 })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;
}

export class StudentLoginDto {
  @ApiProperty({ example: 'STU001' })
  @Transform(({ value }) => (typeof value === 'string' ? normalizeRegistrationNumber(value) : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  registrationNumber!: string;

  @ApiPropertyOptional({ format: 'password', description: 'Required only when a PIN is configured for the student.' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  pin?: string;
}

export class ChangePasswordDto {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  currentPassword!: string;

  @ApiProperty({ format: 'password', minLength: 12 })
  @IsString()
  @MinLength(12)
  @MaxLength(256)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'New password needs upper-case, lower-case and a number.',
  })
  newPassword!: string;
}

function durationMilliseconds(value: string) {
  const match = /^(\d+)(ms|s|m|h|d|w)$/.exec(value);
  if (!match) return 8 * 60 * 60 * 1000;
  const factors = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  return Number(match[1]) * factors[match[2] as keyof typeof factors];
}

@Injectable()
export class LoginLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();

  consume(scope: 'admin' | 'student', ip: string, identifier: string, limit: number) {
    const now = Date.now();
    const normalized = identifier.trim().toLocaleLowerCase('en-US');
    const key = `${scope}:${ip}:${normalized}`;
    const current = this.attempts.get(key);
    if (!current || current.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      return key;
    }
    if (current.count >= limit) {
      throw new HttpException(
        { message: 'Too many login attempts. Try again shortly.', code: 'RATE_LIMIT_EXCEEDED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    current.count += 1;
    return key;
  }

  clear(key: string) {
    this.attempts.delete(key);
  }
}

@Injectable()
export class AuthService {
  private readonly dummyHash = argon2.hash('constant-time-placeholder-credential');

  constructor(
    private readonly db: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly limiter: LoginLimiter,
    private readonly config: ConfigService,
  ) {}

  private cookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.config.getOrThrow<boolean>('COOKIE_SECURE'),
      path: '/',
    };
  }

  private setCookie(response: Response, principal: Principal) {
    response.cookie(COOKIE_NAME, this.jwt.sign(principal), {
      ...this.cookieOptions(),
      maxAge: durationMilliseconds(this.config.getOrThrow<string>('JWT_EXPIRES_IN')),
    });
  }

  clearCookie(response: Response) {
    response.clearCookie(COOKIE_NAME, this.cookieOptions());
  }

  async adminLogin(dto: AdminLoginDto, response: Response, ip: string) {
    const rateKey = this.limiter.consume('admin', ip, dto.username, 5);
    const admin = await this.db.admin.findUnique({ where: { username: dto.username } });
    const passwordMatches = await argon2.verify(admin?.passwordHash ?? (await this.dummyHash), dto.password);
    if (!admin || !passwordMatches) {
      throw new UnauthorizedException({ message: 'Invalid username or password.', code: 'INVALID_CREDENTIALS' });
    }
    if (!admin.isActive) {
      throw new ForbiddenException({ message: 'This account is inactive.', code: 'ACCOUNT_INACTIVE' });
    }

    this.limiter.clear(rateKey);
    const lastLoginAt = new Date();
    await this.db.admin.update({ where: { id: admin.id }, data: { lastLoginAt } });
    await this.audit.record(admin.id, 'ADMIN_LOGIN', 'Admin', admin.id);
    this.setCookie(response, { sub: admin.id, role: 'ADMIN', version: admin.sessionVersion });
    return {
      id: admin.id,
      username: admin.username,
      role: 'ADMIN' as const,
      mustChangePassword: admin.mustChangePassword,
      lastLoginAt,
    };
  }

  async studentLogin(dto: StudentLoginDto, response: Response, ip: string) {
    const registrationNumber = normalizeRegistrationNumber(dto.registrationNumber);
    const rateKey = this.limiter.consume('student', ip, registrationNumber, 12);
    const student = await this.db.student.findUnique({ where: { registrationNumber } });
    let credentialsMatch = false;
    if (student?.pinHash) {
      credentialsMatch = typeof dto.pin === 'string' && dto.pin.length > 0 && (await argon2.verify(student.pinHash, dto.pin));
    } else if (student) {
      credentialsMatch = true;
    } else {
      await argon2.verify(await this.dummyHash, dto.pin ?? '');
    }
    if (!student || !credentialsMatch) {
      throw new UnauthorizedException({ message: 'Invalid registration number or PIN.', code: 'INVALID_CREDENTIALS' });
    }
    if (!student.isActive) {
      throw new ForbiddenException({ message: 'This account is inactive.', code: 'ACCOUNT_INACTIVE' });
    }

    this.limiter.clear(rateKey);
    this.setCookie(response, { sub: student.id, role: 'STUDENT' });
    return {
      id: student.id,
      role: 'STUDENT' as const,
      registrationNumber: student.registrationNumber,
      firstName: student.firstName,
      lastName: student.lastName,
      name: `${student.firstName} ${student.lastName}`,
      classLevel: student.classLevel,
    };
  }

  async me(principal: Principal) {
    if (principal.role === 'ADMIN') {
      const admin = await this.db.admin.findUnique({
        where: { id: principal.sub },
        select: { id: true, username: true, mustChangePassword: true, lastLoginAt: true },
      });
      if (!admin) throw new UnauthorizedException({ message: 'Session is invalid or expired.', code: 'INVALID_SESSION' });
      return { ...admin, role: 'ADMIN' as const };
    }
    const student = await this.db.student.findUnique({
      where: { id: principal.sub },
      select: { id: true, registrationNumber: true, firstName: true, lastName: true, classLevel: true },
    });
    if (!student) throw new UnauthorizedException({ message: 'Session is invalid or expired.', code: 'INVALID_SESSION' });
    return { ...student, name: `${student.firstName} ${student.lastName}`, role: 'STUDENT' as const };
  }

  async changePassword(adminId: string, dto: ChangePasswordDto, response: Response) {
    const admin = await this.db.admin.findUnique({ where: { id: adminId } });
    if (!admin || !(await argon2.verify(admin.passwordHash, dto.currentPassword))) {
      throw new UnauthorizedException({ message: 'Current password is incorrect.', code: 'INVALID_CREDENTIALS' });
    }
    if (await argon2.verify(admin.passwordHash, dto.newPassword)) {
      throw new HttpException(
        { message: 'New password must differ from the current password.', code: 'PASSWORD_REUSE_NOT_ALLOWED' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const next = await this.db.admin.update({
      where: { id: adminId },
      data: {
        passwordHash: await argon2.hash(dto.newPassword),
        mustChangePassword: false,
        sessionVersion: { increment: 1 },
      },
    });
    await this.audit.record(adminId, 'PASSWORD_CHANGE', 'Admin', adminId);
    this.setCookie(response, { sub: adminId, role: 'ADMIN', version: next.sessionVersion });
    return { changed: true, mustChangePassword: false };
  }
}

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @ApiOperation({ summary: 'Sign in an administrator' })
  @ApiOkResponse({ description: 'Safe administrator profile and forced-password-change status.' })
  @ApiUnauthorizedResponse({ description: 'Unknown username or incorrect password; both use the same response.' })
  @ApiForbiddenResponse({ description: 'The account exists, credentials are valid, and the account is inactive.' })
  @ApiTooManyRequestsResponse({ description: 'Five failed attempts for the IP/account pair within five minutes.' })
  @Post('admin/login')
  adminLogin(@Body() dto: AdminLoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.adminLogin(dto, response, request.ip ?? 'local');
  }

  @Public()
  @ApiOperation({ summary: 'Sign in a student' })
  @ApiOkResponse({ description: 'Safe student profile. Password/PIN hashes are never returned.' })
  @ApiUnauthorizedResponse({ description: 'Unknown registration number, incorrect PIN, or missing required PIN.' })
  @ApiForbiddenResponse({ description: 'The account exists, credentials are valid, and the account is inactive.' })
  @ApiTooManyRequestsResponse({ description: 'Twelve failed attempts for the IP/account pair within five minutes.' })
  @Post('student/login')
  studentLogin(@Body() dto: StudentLoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.studentLogin(dto, response, request.ip ?? 'local');
  }

  @Public()
  @ApiOperation({ summary: 'Clear the authentication cookie' })
  @Post(['logout', 'admin/logout'])
  logout(@Res({ passthrough: true }) response: Response) {
    this.auth.clearCookie(response);
    return { loggedOut: true };
  }

  @AllowPasswordChangeRequired()
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Return the authenticated user’s safe server-derived profile' })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, expired, inactive, or invalidated session.' })
  @Get('me')
  me(@CurrentUser() principal: Principal) {
    return this.auth.me(principal);
  }

  @AllowPasswordChangeRequired()
  @UseGuards(AdminGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Replace an administrator password and invalidate older sessions' })
  @ApiUnauthorizedResponse({ description: 'Missing session or incorrect current password.' })
  @ApiForbiddenResponse({ description: 'Authenticated user is not an administrator.' })
  @Post('change-password')
  changePassword(
    @CurrentUser('sub') adminId: string,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.changePassword(adminId, dto, response);
  }
}
