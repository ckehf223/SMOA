import { useEffect } from 'react';
import { usePageSize } from '../components/ui/Pagination';
import { useListPage } from './useListPage';
import { useReport } from './useData';

interface PageData<R> { items: R[]; total: number; page?: number; size?: number; limit?: number; offset?: number }
/** 서버가 나눠 주는 목록. 조건이 바뀌면 첫 페이지로 가고, 줄어든 목록에서는 마지막 페이지로 맞춘다. */
export function useServerList<R>(sizeKey: string, url: string, { offset = false, fallback = 25, enabled = true, changedAt }: {
  offset?: boolean; fallback?: number; enabled?: boolean; changedAt?: () => number;
} = {}) {
  const [size, saveSize] = usePageSize(sizeKey, fallback), [page, setPage] = useListPage(sizeKey, url);
  const paging = offset ? `limit=${size}&offset=${(page - 1) * size}` : `page=${page}&size=${size}`;
  const query = useReport<PageData<R>>(enabled ? url + (url.includes('?') ? '&' : '?') + paging : null, changedAt), total = query.data?.total ?? 0, pages = Math.max(1, Math.ceil(total / size));
  useEffect(() => { if (!query.stale && query.data && page > pages) setPage(pages); }, [query.stale, query.data, page, pages, url]);
  return { query, items: query.data?.items ?? [], total, pages, page: Math.min(page, pages), size, setPage, setSize: (next: number) => { saveSize(next); setPage(1); } };
}
export type ServerList<R> = ReturnType<typeof useServerList<R>>;
