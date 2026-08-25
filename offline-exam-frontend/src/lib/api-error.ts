export type ApiErrorKind =
  | 'AUTH'
  | 'FORBIDDEN'
  | 'RATE_LIMIT'
  | 'VALIDATION'
  | 'SERVER_UNAVAILABLE'
  | 'UNKNOWN';

export class ApiError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly errors?: string[] | Record<string, unknown> | null;
  readonly requestId?: string | null;
  readonly kind: ApiErrorKind;

  constructor(
    message: string,
    kind: ApiErrorKind,
    status?: number,
    code?: string,
    errors?: string[] | Record<string, unknown> | null,
    requestId?: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.requestId = requestId;
  }
}
