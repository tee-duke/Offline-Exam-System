import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-error';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.kind === 'AUTH' || error.kind === 'FORBIDDEN')) {
          return false;
        }
        return failureCount < 2;
      },
      staleTime: 30000,
    },
  },
});
