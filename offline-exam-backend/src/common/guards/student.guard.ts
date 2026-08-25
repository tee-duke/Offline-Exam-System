import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../modules/auth/auth.types';

@Injectable()
export class StudentGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (context.switchToHttp().getRequest<AuthenticatedRequest>().user?.role === 'STUDENT') return true;
    throw new ForbiddenException({ message: 'Student access required.', code: 'FORBIDDEN' });
  }
}
