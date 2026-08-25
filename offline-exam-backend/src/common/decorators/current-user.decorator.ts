import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, Principal } from '../../modules/auth/auth.types';

export const CurrentUser = createParamDecorator(
  (field: keyof Principal | undefined, context: ExecutionContext): Principal | Principal[keyof Principal] => {
    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    return field ? principal[field] : principal;
  },
);
