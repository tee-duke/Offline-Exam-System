import { Controller, Get, INestApplication, Param, UseGuards, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { ApiExceptionFilter, ResponseInterceptor } from '../src/common/api';
import { AuditService } from '../src/common/audit.service';
import { Public } from '../src/common/decorators/public.decorator';
import { Roles } from '../src/common/decorators/roles.decorator';
import { AdminGuard } from '../src/common/guards/admin.guard';
import { AuthGuard } from '../src/common/guards/auth.guard';
import { PasswordChangeRequiredGuard } from '../src/common/guards/password-change-required.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { StudentGuard } from '../src/common/guards/student.guard';
import { StudentOwnershipGuard } from '../src/common/guards/student-ownership.guard';
import { PrismaService } from '../src/database/prisma.service';
import { AuthController, AuthService, LoginLimiter } from '../src/modules/auth/auth';

@Controller('test-authz')
class AuthorizationTestController {
  @Public()
  @Get('public')
  publicRoute() {
    return { public: true };
  }

  @UseGuards(AdminGuard)
  @Get('admin')
  adminRoute() {
    return { admin: true };
  }

  @Roles('ADMIN')
  @Get('role-admin')
  roleAdminRoute() {
    return { admin: true };
  }

  @UseGuards(StudentGuard)
  @Get('student')
  studentRoute() {
    return { student: true };
  }

  @UseGuards(StudentOwnershipGuard)
  @Get('students/:id')
  ownedStudent(@Param('id') id: string) {
    return { id };
  }

  @Get('sensitive')
  sensitiveRoute() {
    return { sensitive: true };
  }
}

type AdminRecord = {
  id: string;
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  sessionVersion: number;
  isActive: boolean;
  lastLoginAt: Date | null;
};

type StudentRecord = {
  id: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  classLevel: string;
  pinHash: string | null;
  isActive: boolean;
};

function selected<T extends object>(record: T, select?: Record<string, boolean>) {
  if (!select) return record;
  return Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, record[key as keyof T]]));
}

describe('authentication and authorization', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let admins: AdminRecord[];
  let students: StudentRecord[];
  let audits: Array<Record<string, unknown>>;

  const cookie = (response: request.Response) => response.headers['set-cookie']?.[0]?.split(';')[0] as string;

  beforeAll(async () => {
    const passwordHash = await argon2.hash('InitialPassword1');
    const inactivePasswordHash = await argon2.hash('InactivePassword1');
    const studentPinHash = await argon2.hash('2468');
    const inactivePinHash = await argon2.hash('1357');
    admins = [
      {
        id: 'admin-1',
        username: 'admin',
        passwordHash,
        mustChangePassword: true,
        sessionVersion: 1,
        isActive: true,
        lastLoginAt: null,
      },
      {
        id: 'admin-inactive',
        username: 'inactive-admin',
        passwordHash: inactivePasswordHash,
        mustChangePassword: false,
        sessionVersion: 1,
        isActive: false,
        lastLoginAt: null,
      },
    ];
    students = [
      {
        id: 'student-1',
        registrationNumber: 'STU001',
        firstName: 'Ada',
        lastName: 'Okafor',
        classLevel: 'SS2',
        pinHash: studentPinHash,
        isActive: true,
      },
      {
        id: 'student-2',
        registrationNumber: 'STU002',
        firstName: 'Musa',
        lastName: 'Bello',
        classLevel: 'SS3',
        pinHash: null,
        isActive: true,
      },
      {
        id: 'student-inactive',
        registrationNumber: 'STU999',
        firstName: 'Inactive',
        lastName: 'Student',
        classLevel: 'SS1',
        pinHash: inactivePinHash,
        isActive: false,
      },
    ];
    audits = [];

    const database = {
      admin: {
        findUnique: jest.fn(({ where, select }: { where: { id?: string; username?: string }; select?: Record<string, boolean> }) => {
          const found = admins.find((admin) => (where.id ? admin.id === where.id : admin.username === where.username));
          return found ? selected(found, select) : null;
        }),
        update: jest.fn(({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const admin = admins.find((candidate) => candidate.id === where.id);
          if (!admin) throw new Error('Admin not found');
          if (data.lastLoginAt instanceof Date) admin.lastLoginAt = data.lastLoginAt;
          if (typeof data.passwordHash === 'string') admin.passwordHash = data.passwordHash;
          if (typeof data.mustChangePassword === 'boolean') admin.mustChangePassword = data.mustChangePassword;
          if (data.sessionVersion && typeof data.sessionVersion === 'object') admin.sessionVersion += 1;
          return admin;
        }),
      },
      student: {
        findUnique: jest.fn(
          ({ where, select }: { where: { id?: string; registrationNumber?: string }; select?: Record<string, boolean> }) => {
            const found = students.find((student) =>
              where.id ? student.id === where.id : student.registrationNumber === where.registrationNumber,
            );
            return found ? selected(found, select) : null;
          },
        ),
      },
      auditLog: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          audits.push(data);
          return data;
        }),
      },
    };
    const config = {
      getOrThrow: jest.fn((key: string) => {
        if (key === 'COOKIE_SECURE') return false;
        if (key === 'JWT_EXPIRES_IN') return '1h';
        throw new Error(`Unexpected config key ${key}`);
      }),
    };

    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-jwt-secret-that-is-at-least-32-characters', signOptions: { expiresIn: '1h' } })],
      controllers: [AuthController, AuthorizationTestController],
      providers: [
        { provide: PrismaService, useValue: database },
        { provide: ConfigService, useValue: config },
        AuditService,
        AuthService,
        LoginLimiter,
        AuthGuard,
        AdminGuard,
        StudentGuard,
        StudentOwnershipGuard,
        PasswordChangeRequiredGuard,
        RolesGuard,
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalGuards(
      module.get(AuthGuard),
      module.get(PasswordChangeRequiredGuard),
      module.get(RolesGuard),
    );
    await app.init();
    jwt = module.get(JwtService);
  });

  afterAll(() => app.close());

  it('uses the public-route decorator to bypass authentication', async () => {
    await request(app.getHttpServer()).get('/api/v1/test-authz/public').expect(200);
  });

  it('logs in an administrator, records last login/audit, and returns no hash', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'admin', password: 'InitialPassword1' })
      .expect(201);
    expect(response.body.data).toMatchObject({ id: 'admin-1', username: 'admin', role: 'ADMIN', mustChangePassword: true });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(response.headers['set-cookie'][0]).toContain('SameSite=Lax');
    expect(response.headers['set-cookie'][0]).not.toContain('Secure');
    expect(admins[0].lastLoginAt).toBeInstanceOf(Date);
    expect(audits.at(-1)).toMatchObject({ adminId: 'admin-1', action: 'ADMIN_LOGIN' });
    expect(JSON.stringify(audits.at(-1))).not.toContain('InitialPassword1');
  });

  it('returns the same generic response for an unknown admin and a wrong password', async () => {
    const wrong = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'admin', password: 'x' })
      .expect(401);
    const unknown = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'unknown-admin', password: 'x' })
      .expect(401);
    expect(wrong.body).toMatchObject({ message: 'Invalid username or password.', code: 'INVALID_CREDENTIALS' });
    expect(unknown.body).toMatchObject({ message: wrong.body.message, code: wrong.body.code });
  });

  it('rejects an inactive administrator', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'inactive-admin', password: 'InactivePassword1' })
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('ACCOUNT_INACTIVE'));
  });

  it('logs in a student with a configured PIN and returns only a safe profile', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/student/login')
      .send({ registrationNumber: 'STU001', pin: '2468' })
      .expect(201);
    expect(response.body.data).toMatchObject({
      id: 'student-1',
      role: 'STUDENT',
      registrationNumber: 'STU001',
      firstName: 'Ada',
      classLevel: 'SS2',
    });
    expect(JSON.stringify(response.body)).not.toContain('pinHash');
  });

  it('rejects an incorrect or missing required student PIN', async () => {
    for (const payload of [
      { registrationNumber: 'STU001', pin: '0000' },
      { registrationNumber: 'STU001' },
    ]) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/student/login')
        .send(payload)
        .expect(401)
        .expect(({ body }) => expect(body.code).toBe('INVALID_CREDENTIALS'));
    }
  });

  it('allows a student without a configured PIN and rejects an inactive student', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/student/login')
      .send({ registrationNumber: 'STU002' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/auth/student/login')
      .send({ registrationNumber: 'STU999', pin: '1357' })
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('ACCOUNT_INACTIVE'));
  });

  it('returns safe database-derived profiles from auth/me for both roles', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'admin', password: 'InitialPassword1' });
    const adminMe = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie(adminLogin))
      .expect(200);
    expect(adminMe.body.data).toMatchObject({ id: 'admin-1', username: 'admin', role: 'ADMIN' });
    expect(JSON.stringify(adminMe.body)).not.toContain('passwordHash');

    const studentLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/student/login')
      .send({ registrationNumber: 'STU001', pin: '2468' });
    const studentMe = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie(studentLogin))
      .expect(200);
    expect(studentMe.body.data).toMatchObject({ id: 'student-1', registrationNumber: 'STU001', role: 'STUDENT' });
    expect(JSON.stringify(studentMe.body)).not.toContain('pinHash');
  });

  it('clears the authentication cookie through shared and legacy logout routes', async () => {
    for (const route of ['/api/v1/auth/logout', '/api/v1/auth/admin/logout']) {
      const response = await request(app.getHttpServer()).post(route).expect(201);
      expect(response.headers['set-cookie'][0]).toContain('access_token=;');
      expect(response.headers['set-cookie'][0]).toContain('Path=/');
    }
  });

  it('returns 401 for a protected endpoint without authentication', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/test-authz/admin')
      .expect(401)
      .expect(({ body }) => expect(body.code).toBe('AUTHENTICATION_REQUIRED'));
  });

  it('returns 403 when a student accesses admin guards or admin role metadata', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/student/login')
      .send({ registrationNumber: 'STU001', pin: '2468' });
    for (const route of ['/api/v1/test-authz/admin', '/api/v1/test-authz/role-admin']) {
      await request(app.getHttpServer()).get(route).set('Cookie', cookie(login)).expect(403);
    }
  });

  it('enforces student-only and student resource ownership guards', async () => {
    const studentLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/student/login')
      .send({ registrationNumber: 'STU001', pin: '2468' });
    const studentCookie = cookie(studentLogin);
    await request(app.getHttpServer()).get('/api/v1/test-authz/student').set('Cookie', studentCookie).expect(200);
    await request(app.getHttpServer()).get('/api/v1/test-authz/students/student-1').set('Cookie', studentCookie).expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/test-authz/students/student-2')
      .set('Cookie', studentCookie)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('RESOURCE_OWNERSHIP_REQUIRED'));
  });

  it('rejects invalid and expired tokens', async () => {
    const expired = jwt.sign({ sub: 'student-1', role: 'STUDENT' }, { expiresIn: -1 });
    for (const token of ['not-a-jwt', expired]) {
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `access_token=${token}`)
        .expect(401)
        .expect(({ body }) => expect(body.code).toBe('INVALID_SESSION'));
    }
  });

  it('rate limits by IP and normalized account identifier with a stable code', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/admin/login')
        .send({ username: 'rate-limited-account', password: 'WrongPassword1' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: ' RATE-LIMITED-ACCOUNT ', password: 'WrongPassword1' })
      .expect(429)
      .expect(({ body }) => expect(body.code).toBe('RATE_LIMIT_EXCEEDED'));
  });

  it('enforces forced password change while allowing me and password change', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'admin', password: 'InitialPassword1' });
    const adminCookie = cookie(login);
    await request(app.getHttpServer())
      .get('/api/v1/test-authz/sensitive')
      .set('Cookie', adminCookie)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('PASSWORD_CHANGE_REQUIRED'));
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', adminCookie).expect(200);
  });

  it('rejects an incorrect current password and password reuse', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'admin', password: 'InitialPassword1' });
    const adminCookie = cookie(login);
    await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Cookie', adminCookie)
      .send({ currentPassword: 'WrongPassword1', newPassword: 'AnotherPassword2' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Cookie', adminCookie)
      .send({ currentPassword: 'InitialPassword1', newPassword: 'InitialPassword1' })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('PASSWORD_REUSE_NOT_ALLOWED'));
  });

  it('changes the password, audits it, rotates the session version, and invalidates the old token', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/admin/login')
      .send({ username: 'admin', password: 'InitialPassword1' });
    const oldCookie = cookie(login);
    const changed = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Cookie', oldCookie)
      .send({ currentPassword: 'InitialPassword1', newPassword: 'ReplacementPassword2' })
      .expect(201);
    expect(changed.body.data).toEqual({ changed: true, mustChangePassword: false });
    expect(admins[0]).toMatchObject({ mustChangePassword: false, sessionVersion: 2 });
    expect(await argon2.verify(admins[0].passwordHash, 'ReplacementPassword2')).toBe(true);
    expect(audits.at(-1)).toMatchObject({ adminId: 'admin-1', action: 'PASSWORD_CHANGE' });
    expect(JSON.stringify(audits.at(-1))).not.toContain('ReplacementPassword2');
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', oldCookie).expect(401);
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie(changed)).expect(200);
  });
});
