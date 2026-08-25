import { BadRequestException } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { formatApiError, ResponseInterceptor } from '../src/common/api';

describe('API response formatting', () => {
  it('formats validation errors with a stable code and request ID', () => {
    const formatted = formatApiError(new BadRequestException(['name must be a string']), false, 'request-1');
    expect(formatted.status).toBe(400);
    expect(formatted.body).toMatchObject({
      success: false,
      message: 'Request validation failed.',
      code: 'VALIDATION_FAILED',
      errors: ['name must be a string'],
      requestId: 'request-1',
    });
  });

  it('does not expose internal messages, details, or stacks in production', () => {
    const formatted = formatApiError(new Error('database path and secret detail'), true, 'request-2');
    expect(formatted.body).toMatchObject({
      message: 'An unexpected error occurred.',
      code: 'INTERNAL_SERVER_ERROR',
      errors: null,
      requestId: 'request-2',
    });
    expect(JSON.stringify(formatted.body)).not.toContain('database path');
    expect(formatted.body).not.toHaveProperty('stack');
  });

  it('wraps successful values in the consistent envelope', async () => {
    const interceptor = new ResponseInterceptor();
    const context = {
      switchToHttp: () => ({ getRequest: () => ({ id: 'request-3' }) }),
    } as never;
    const response = await firstValueFrom(interceptor.intercept(context, { handle: () => of({ ready: true }) }));
    expect(response).toMatchObject({ success: true, data: { ready: true }, requestId: 'request-3' });
  });
});
