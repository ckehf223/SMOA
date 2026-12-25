import { keepPreviousData, queryOptions, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { api } from '../api/client';
import type { Calendar } from '../types/common';

/** 화면을 그리기 전에 꼭 필요한 선택 목록. 5분 동안 다시 조회하지 않는다. */
export function bootQuery<T>(url: string) {
  return queryOptions({ queryKey: ['boot', url], queryFn: ({ signal }) => api.get<T>(url, { signal }), staleTime: 300_000 });
}
export function useBoot<T>(url: string): T {
  return useSuspenseQuery(bootQuery<T>(url)).data;
}
export const calendarQuery = bootQuery<Calendar>('/api/auth/calendar');
export const useCalendar = () => useSuspenseQuery(calendarQuery).data;

/** 조회 결과. 조건을 바꾸거나 실패해도 마지막 결과를 남겨 화면이 비지 않게 한다. */
export function useReport<T>(url: string | null) {
  const last = useRef<T | undefined>(undefined);
  const query = useQuery({
    queryKey: ['report', url], enabled: url !== null, placeholderData: keepPreviousData,
    queryFn: ({ signal }) => api.get<T>(url!, { signal }),
  });
  if (query.data !== undefined) last.current = query.data;
  return {
    data: query.data ?? last.current, error: query.error, fetching: query.isFetching,
    stale: query.isPlaceholderData || (query.isError && last.current !== undefined),
    reload: () => void query.refetch(),
  };
}
export type ReportQuery<T> = ReturnType<typeof useReport<T>>;
