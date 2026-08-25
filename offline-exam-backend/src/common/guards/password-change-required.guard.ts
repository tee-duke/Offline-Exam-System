import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOW_PASSWORD_CHANGE_KEY } from '../decorators/allow-password-change.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { AuthenticatedRequest } from '../../modules/auth/auth.types';

@Injectable()
export class PasswordChangeRequiredGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_PASSWORD_CHANGE_KEY, targets)) return true;
    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (principal?.role !== 'ADMIN' || !principal.mustChangePassword) return true;
    throw new ForbiddenException({
      message: 'Change the initial password before using administration features.',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }
}
