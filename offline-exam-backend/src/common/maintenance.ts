import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';

@Injectable()
export class MaintenanceService {
  private active = false;

  isActive() {
    return this.active;
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active) {
      throw new ServiceUnavailableException({
        message: 'The server is already in maintenance mode.',
        code: 'MAINTENANCE_MODE',
      });
    }
    this.active = true;
    try {
      return await operation();
    } finally {
      this.active = false;
    }
  }
}

@Injectable()
export class MaintenanceGuard implements CanActivate {
  constructor(private readonly maintenance: MaintenanceService) {}

  canActivate(context: ExecutionContext) {
    if (!this.maintenance.isActive()) return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (request.method === 'GET' && request.path.endsWith('/system/health')) return true;
    throw new ServiceUnavailableException({
      message: 'The server is temporarily unavailable while maintenance is in progress.',
      code: 'MAINTENANCE_MODE',
    });
  }
}
