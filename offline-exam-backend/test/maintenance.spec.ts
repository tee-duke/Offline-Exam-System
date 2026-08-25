import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { MaintenanceGuard, MaintenanceService } from '../src/common/maintenance';

function context(path: string, method = 'GET') {
  return {
    switchToHttp: () => ({ getRequest: () => ({ path, method }) }),
  } as unknown as ExecutionContext;
}

describe('maintenance mode', () => {
  it('blocks normal requests, allows health, and always clears after the operation', async () => {
    const maintenance = new MaintenanceService();
    const guard = new MaintenanceGuard(maintenance);
    await maintenance.run(async () => {
      expect(() => guard.canActivate(context('/api/v1/results'))).toThrow(ServiceUnavailableException);
      expect(guard.canActivate(context('/api/v1/system/health'))).toBe(true);
    });
    expect(maintenance.isActive()).toBe(false);
    expect(guard.canActivate(context('/api/v1/results'))).toBe(true);
  });

  it('clears maintenance mode when restoration work fails', async () => {
    const maintenance = new MaintenanceService();
    await expect(maintenance.run(async () => Promise.reject(new Error('restore failed')))).rejects.toThrow('restore failed');
    expect(maintenance.isActive()).toBe(false);
  });
});
