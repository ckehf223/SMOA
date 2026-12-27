import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { districtKey } from '../../lib/districts';
import type { District } from '../../types/common';
import { count, data, type Scope } from './shared';
import './attendance.css';

interface Member extends District { employeeId: string; name: string; className?: string; excluded: boolean }
interface Props {
  scope: Scope;
  districts: District[];
  onSaved: (excludedIds: string[]) => void;
  onClose: () => void;
}
const endpoint = data + '/attendance-exclusions';
const key = (row: Member) => districtKey(row) + row.employeeId;
const label = (row: District) => [row.regionName, row.name || row.districtName].filter(Boolean).join(' / ');

export function AttendanceExclusions({ scope, districts, onSaved, onClose }: Props) {
  const client = useQueryClient();
  const request = useQuery({
    queryKey: ['attendance-exclusions', scope.date], refetchOnMount: 'always', gcTime: 0,
    queryFn: ({ signal }) => api.get<Member[]>(endpoint + '?date=' + encodeURIComponent(scope.date), { signal }),
  });
  const [filter, setFilter] = useState(''), [search, setSearch] = useState(''), [onlyExcluded, setOnlyExcluded] = useState(false);
  const [changed, setChanged] = useState(new Set<string>()), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const rows = request.data ?? [];
  const excluded = (row: Member) => changed.has(key(row)) !== row.excluded;
  const names = new Map(districts.map(area => [districtKey(area), label(area)]));
  const text = search.trim().toLocaleLowerCase();
  const visible = rows.filter(row => (!filter || filter === districtKey(row)) && (!onlyExcluded || excluded(row))
    && (!text || [row.name, row.className, names.get(districtKey(row))].join(' ').toLocaleLowerCase().includes(text)));
  const total = rows.filter(excluded).length;
  function close() {
    if (!saving && (!changed.size || confirm('저장하지 않은 출결 제외 변경을 취소할까요?'))) onClose();
  }
  function toggle(row: Member) {
    const next = new Set(changed);
    if (next.has(key(row))) next.delete(key(row)); else next.add(key(row));
    setChanged(next);
    setError('');
  }
  async function save() {
    if (saving || !changed.size) return;
    const changes = rows.filter(row => changed.has(key(row))).map(row => ({
      regionCode: row.regionCode, districtCode: row.districtCode, employeeId: row.employeeId, excluded: excluded(row),
    }));
    setSaving(true);
    setError('');
    try {
      await api.write('PUT', endpoint, { date: scope.date, changes });
      const affected = (url: unknown) => typeof url === 'string' && ['context', 'summary', 'text-report'].some(name => url.startsWith(data + '/' + name + '?'));
      client.removeQueries({ type: 'inactive', predicate: query => affected(query.queryKey[1]) });
      void client.invalidateQueries({ type: 'active', predicate: query => affected(query.queryKey[1]) });
      toast('출결 제외 설정을 저장했습니다.', 'ok');
      onSaved(changes.filter(row => row.excluded && districtKey(row) === districtKey(scope)).map(row => row.employeeId));
    } catch (failure) {
      setError(errorMessage(failure));
      setSaving(false);
    }
  }
  return <Dialog className="panel attendance-dialog" label="출결 제외 관리" locked={saving} onClose={close}>
    <header><h3>출결 제외 관리</h3><Button look="ghost small" onClick={close} disabled={saving}>닫기</Button></header>
    <p className="muted">{scope.date} 명부 기준입니다. 체크한 사람은 모든 날짜의 전도일보 활동 명단과 집계에서 빠집니다. 체크를 해제하면 기존 기록이 다시 표시됩니다.</p>
    {request.isError ? <LoadError error={request.error} retry={() => void request.refetch()} />
      : !request.isFetchedAfterMount || request.isFetching ? <Notice>구성원을 불러오는 중입니다.</Notice> : <>
        <div className="attendance-filters">
          <Field label="구역 선택"><Select options={[[ '', '전체 구역' ], ...names]} value={filter} onValue={setFilter} /></Field>
          <Field label="구성원 검색"><input type="search" value={search} placeholder="이름, 반, 구역" maxLength={80} onChange={event => setSearch(event.target.value)} /></Field>
        </div>
        <div className="attendance-totals">
          <strong aria-live="polite">출결 제외 {count(total)}명</strong>
          <Button look="small" aria-pressed={onlyExcluded} onClick={() => setOnlyExcluded(!onlyExcluded)}>제외자만 보기</Button>
        </div>
        <ul className="attendance-list" aria-label="출결 제외 대상 선택">
          {visible.map(row => <li key={key(row)} data-excluded={excluded(row)}>
            <label><input type="checkbox" checked={excluded(row)} disabled={saving} onChange={() => toggle(row)} />
              <span><strong>{row.name}</strong><small className="muted">{[names.get(districtKey(row)), row.className].filter(Boolean).join(' · ')}</small></span>
              <span aria-hidden="true">{excluded(row) ? '제외' : '포함'}</span></label>
          </li>)}
          {!visible.length && <li className="daily-empty">{onlyExcluded && !total ? '출결에서 제외한 구성원이 없습니다.' : '조건에 맞는 구성원이 없습니다.'}</li>}
        </ul>
        <footer><span className="muted" role="status">{changed.size ? count(changed.size) + '명 변경' : '변경 사항 없음'}</span>
          <Button look="primary" disabled={!changed.size || saving} onClick={() => void save()}>{saving ? '저장 중…' : '제외 설정 저장'}</Button></footer>
        {error && <Notice kind="error">{error}</Notice>}
      </>}
  </Dialog>;
}
