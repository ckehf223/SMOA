import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './client';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 창 전환이나 팝업 닫기로는 다시 조회하지 않는다.
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 30_000,
      retry: (count, error) => !(error instanceof ApiError) && count < 1,
    },
  },
});
