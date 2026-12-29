import { keepPreviousData, queryOptions, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { api } from '../api/client';
import { changedSince } from '../api/reportChanges';
import type { Calendar } from '../types/common';

/** 화면을 그리기 전에 필요한 선택 목록. 조직·코드와 달력 설정은 저장 후 탭 복귀 시 갱신한다. */
export function bootQuery<T>(url: string) {
  return queryOptions({ queryKey: ['boot', url], queryFn: ({ signal }) => api.get<T>(url, { signal }), staleTime: 300_000,
    refetchOnMount: query => changedSince(url, query.state.dataUpdatedAt, true) ? 'always' : false });
}
export function useBoot<T>(url: string): T {
  return useSuspenseQuery(bootQuery<T>(url)).data;
}
export const calendarQuery = bootQuery<Calendar>('/api/auth/calendar');
export const useCalendar = () => useSuspenseQuery(calendarQuery).data;

/** 조회 결과. 조건을 바꾸거나 실패해도 마지막 결과를 남겨 화면이 비지 않게 한다. */
export function useReport<T>(url: string | null, { refreshOnOpen = false } = {}) {
  const last = useRef<T | undefined>(undefined);
  const query = useQuery<T>({
    queryKey: ['report', url], enabled: url !== null, placeholderData: keepPreviousData,
    // 조건이나 페이지를 바꾸면 서버에서 읽고, 같은 업무 탭으로 복귀할 때는 관련 저장이 있었을 때만 갱신한다.
    staleTime: 0, refetchOnMount: query => refreshOnOpen || changedSince(url, query.state.dataUpdatedAt),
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

/** 수정·삭제 창은 열 때마다 원본과 버전을 함께 읽는다. 이전 값으로 입력란을 초기화하지 않는다. */
export function useCurrentItem<T>(url: string | null) {
  const query = useQuery({
    queryKey: ['current-item', url], enabled: url !== null, gcTime: 0, staleTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => api.get<T>(url!, { signal }),
  });
  return {
    data: query.isSuccess && query.isFetchedAfterMount && !query.isFetching ? query.data : undefined,
    error: query.error, fetching: query.isFetching, stale: query.isError, reload: () => void query.refetch(),
  };
}
