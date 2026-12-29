import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api/client';
import { districtKey, splitDistrict } from '../lib/districts';
import { queryString } from '../lib/query';
import type { Row } from '../types/common';
import { useCurrentItem } from './useData';

/** 선택한 일자의 명부에서 구역과 인도자를 고른다. 추천은 직접 고르기 전 한 번만 적용한다. */
export function useAssignment(endpoint: string, { date: firstDate, district: firstDistrict = '', applicationId, recommend = true, enabled = true, texts }: {
  date: string; district?: string; applicationId?: string; recommend?: boolean; enabled?: boolean; texts: { empty: string; loading: string; applied: string; ready: string };
}) {
  const [value, setValue] = useState({ date: firstDate, district: firstDistrict, employee: '' }), offered = useRef(!recommend), [applied, setApplied] = useState(false), [missing, setMissing] = useState(false);
  const query = useCurrentItem<Row>(enabled && value.date ? endpoint + queryString({ date: value.date, applicationId, ...splitDistrict(value.district) }) : null);
  const current = !query.stale && !query.fetching && !query.error ? query.data : undefined, employees: Row[] = value.district ? current?.employees ?? [] : [];
  useEffect(() => {
    if (!current) return;
    const choices = new Set((current.districts as Row[]).map(districtKey)), recommended = current.recommended as Row | undefined, target = districtKey(recommended);
    const first = !offered.current && !value.district && !value.employee && choices.has(target);
    offered.current = true;
    if (first) { setApplied(true); setValue({ ...value, district: target, employee: String(recommended!.employeeId) }); return; }
    const district = choices.has(value.district) ? value.district : '', employee = district && (current.employees as Row[]).some(row => String(row.id) === value.employee) ? value.employee : '';
    if (value.employee && !employee) setMissing(true);
    if (district !== value.district || employee !== value.employee) setValue({ ...value, district, employee });
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<typeof value>) => { setMissing(false); if (!('date' in patch)) setApplied(false); setValue({ ...value, ...patch, ...('district' in patch ? { employee: '' } : {}) }); };
  const ready = !!current, message = !value.date ? texts.empty : query.error ? errorMessage(query.error) : !ready ? texts.loading : applied && value.employee ? texts.applied
    : missing ? '선택한 일자의 명부에 기존 인도자가 없어 다시 선택해 주세요.' : current.recommendationMessage || texts.ready;
  return { ...value, set, ready, message, reload: query.reload, districts: ((current ?? query.data)?.districts ?? []) as Row[], employees };
}
export type Assignment = ReturnType<typeof useAssignment>;
