export type ApiSuccessEnvelope<T> = {
  success: true;
  message: string;
  data: T;
  requestId: string | null;
  timestamp: string;
};

export type ApiErrorDetails = string[] | Record<string, unknown> | null;

export type ApiErrorEnvelope = {
  success: false;
  message: string;
  code: string;
  errors: ApiErrorDetails;
  requestId: string | null;
  timestamp: string;
};

export type PaginationMetadata = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type PaginatedData<T> = {
  items: T[];
  pagination: PaginationMetadata;
};
