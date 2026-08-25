import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../modules/auth/auth.types';

@Injectable()
export class StudentOwnershipGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.user.role === 'ADMIN' || request.user.sub === request.params.id) return true;
    throw new ForbiddenException({ message: 'You cannot access another student’s resource.', code: 'RESOURCE_OWNERSHIP_REQUIRED' });
  }
}
