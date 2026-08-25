import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../modules/auth/auth.types';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (context.switchToHttp().getRequest<AuthenticatedRequest>().user?.role === 'ADMIN') return true;
    throw new ForbiddenException({ message: 'Administrator access required.', code: 'FORBIDDEN' });
  }
}
