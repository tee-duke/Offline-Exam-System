import type { Request } from 'express';

export type Role = 'ADMIN' | 'STUDENT';

export type Principal = {
  sub: string;
  role: Role;
  version?: number;
  mustChangePassword?: boolean;
};

export type AuthenticatedRequest = Request & { user: Principal };
