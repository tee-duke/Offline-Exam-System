import {
  ArgumentsHost,
  CallHandler,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { map, Observable } from 'rxjs';

type ErrorDetails = string[] | Record<string, unknown> | null;
type RequestWithId = Request & { id?: string };

const STATUS_CODES: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_FAILED',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'RESOURCE_NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

function messageAndDetails(body: unknown, status: number): { message: string; details: ErrorDetails; code?: string } {
  if (typeof body === 'string') return { message: body, details: null };
  if (body && typeof body === 'object') {
    const value = body as Record<string, unknown>;
    const rawMessage = value.message;
    const messages = Array.isArray(rawMessage) ? rawMessage.map(String) : null;
    return {
      message: messages ? 'Request validation failed.' : typeof rawMessage === 'string' ? rawMessage : 'Request failed.',
      details: messages ?? (value.errors && typeof value.errors === 'object' ? (value.errors as ErrorDetails) : null),
      code: typeof value.code === 'string' ? value.code : undefined,
    };
  }
  return { message: status >= 500 ? 'An unexpected error occurred.' : 'Request failed.', details: null };
}

export function formatApiError(error: unknown, production: boolean, requestId?: string) {
  let status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
  let body: unknown = error instanceof HttpException ? error.getResponse() : null;

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      status = HttpStatus.CONFLICT;
      body = { message: 'A record with that unique value already exists.', code: 'UNIQUE_CONSTRAINT_VIOLATION' };
    } else if (error.code === 'P2025') {
      status = HttpStatus.NOT_FOUND;
      body = { message: 'The requested record was not found.', code: 'RESOURCE_NOT_FOUND' };
    } else if (error.code === 'P2003') {
      status = HttpStatus.CONFLICT;
      body = { message: 'The operation conflicts with related records.', code: 'FOREIGN_KEY_CONSTRAINT' };
    }
  }

  const parsed = messageAndDetails(body, status);
  const internal = status >= 500;
  return {
    status,
    body: {
      success: false as const,
      message: internal && production ? 'An unexpected error occurred.' : parsed.message,
      code: internal ? 'INTERNAL_SERVER_ERROR' : parsed.code ?? STATUS_CODES[status] ?? 'REQUEST_FAILED',
      errors: internal && production ? null : parsed.details,
      requestId: requestId ?? null,
      timestamp: new Date().toISOString(),
    },
  };
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithId>();
    return next.handle().pipe(
      map((data) => ({
        success: true,
        message: 'Request completed successfully.',
        data: data ?? null,
        requestId: request.id ?? null,
        timestamp: new Date().toISOString(),
      })),
    );
  }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<RequestWithId>();
    const formatted = formatApiError(error, process.env.NODE_ENV === 'production', request.id);
    const log = {
      event: 'request_error',
      requestId: request.id,
      method: request.method,
      path: request.originalUrl,
      statusCode: formatted.status,
      errorCode: formatted.body.code,
    };
    if (formatted.status >= 500) this.logger.error(log, error instanceof Error ? error.stack : undefined);
    else this.logger.warn(log);
    response.status(formatted.status).json(formatted.body);
  }
}
