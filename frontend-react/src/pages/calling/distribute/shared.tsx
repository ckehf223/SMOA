import { useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import type { MemberOption } from '../../../components/ui/MemberPicker';
import type { Row } from '../../../types/common';

/** 이름만으로 사람을 정하지 않도록 명부의 구역을 함께 보여준다. */
export function useCallers(base: string, opts: Row) {
  const names = useMemo(() => new Map<string, string>((opts.districts || []).map((item: Row) => [`${item.regionCode}|${item.districtCode}`, item.name])), [opts]);
  const districtName = useCallback((row: Row) => names.get(`${row.regionCode}|${row.districtCode}`) || '구역 미지정', [names]);
  const members = useCallback(async (q: string): Promise<MemberOption[]> => (await api.get<Row[]>(`${base}/members?${new URLSearchParams({ ...(q && { q }), limit: '500' })}`)).map(row => { const group = names.get(`${row.regionCode}|${row.districtCode}`); return { id: String(row.id), name: row.name, group: group || '구역 미입력', detail: group || '' }; }), [base, names]);
  return { districtName, members };
}
export function ProgressBar({ percent, wide }: { percent: number; wide?: boolean }) {
  const Tag = wide ? 'div' : 'span';
  return <Tag className={wide ? 'cd-bar cd-bar-wide' : 'cd-bar'} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: percent + '%' }} /></Tag>;
}
export const readStore = (key: string): Row => { try { return JSON.parse(localStorage.getItem(key)!) || {}; } catch { return {}; } };
