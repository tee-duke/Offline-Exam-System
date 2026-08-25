import { CanActivate, ExecutionContext, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PrismaService } from '../../database/prisma.service';
import type { Principal } from '../../modules/auth/auth.types';

type RequestWithUser = Request & { user?: Principal };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly db: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (request.user) return true;
    const token = request.cookies?.access_token as string | undefined;
    if (!token) {
      throw new UnauthorizedException({ message: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
    }

    try {
      const payload = this.jwt.verify<Principal>(token);
      if (!payload || typeof payload.sub !== 'string' || !['ADMIN', 'STUDENT'].includes(payload.role)) throw new Error();

      if (payload.role === 'ADMIN') {
        const admin = await this.db.admin.findUnique({
          where: { id: payload.sub },
          select: { isActive: true, sessionVersion: true, mustChangePassword: true },
        });
        if (!admin?.isActive || !Number.isInteger(payload.version) || admin.sessionVersion !== payload.version) throw new Error();
        payload.mustChangePassword = admin.mustChangePassword;
      } else {
        const student = await this.db.student.findUnique({ where: { id: payload.sub }, select: { isActive: true } });
        if (!student?.isActive) throw new Error();
        delete payload.version;
        delete payload.mustChangePassword;
      }

      request.user = payload;
      return true;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new UnauthorizedException({ message: 'Session is invalid or expired.', code: 'INVALID_SESSION' });
    }
  }
}
