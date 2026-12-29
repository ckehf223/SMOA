import { assignmentChange, DUPLICATE_ASSIGNMENT_MESSAGE, koreaDay, pendingRound } from '@legacy/calling-distribute-model.js';
import { useEffect, useRef, useState } from 'react';
import { Button, Notice } from '../../../components/ui/basic';
import { MemberPicker, type MemberOption } from '../../../components/ui/MemberPicker';
import { TablePagination } from '../../../components/ui/Pagination';
import { toast } from '../../../components/ui/toast';
import type { Row } from '../../../types/common';
import { displayPhone, useSheet } from './context';
import type { SheetHandle } from './Sheet';
import { TargetDialog } from '../distribute/TargetDialog';
import { useAssignmentResult } from '../distribute/useAssignmentResult';
import './pending.css';

interface Props {
  rows: Row[]; total: number; page: number; pages: number; setPage: (page: number) => void;
  search: string; onSearch: (value: string) => void;
  caller: string; onCaller: (key: string) => void;
  onChange?: (changes: unknown[], name?: string) => Promise<void>;
  onResult: SheetHandle['openResult']; onSaved?: () => void;
}
interface Entry { row: Row; round: Row }

export function PendingAssignments({ rows, total, page, pages, setPage, search, onSearch, caller, onCaller, onChange, onResult, onSaved }: Props) {
  const { opts, store, base, members, districtName } = useSheet();
  const [draft, setDraft] = useState(search), [target, setTarget] = useState<Entry | null>(null);
  const [choosing, setChoosing] = useState<{ one?: Entry } | null>(null);
  const [picked, setPicked] = useState<ReadonlyMap<string, Entry>>(new Map());
  const all = useRef<HTMLInputElement>(null), previousPage = useRef(page);
  const data = store.result?.pendingView ? store.result : null, callers = data?.pendingCallers ?? [];
  const entries: Entry[] = rows.flatMap(row => {
    const round: Row | null = pendingRound(row);
    return round ? [{ row, round }] : [];
  });
  const hasDuplicate = [...picked.values()].some(({ row }) => row.assignmentDuplicate);
  const selected = entries.filter(({ row }) => picked.has(row.id)).length;
  const busy = store.loading || store.saving, writable = !!onChange && store.fresh && !store.error;
  const result = useAssignmentResult({
    openResult: onResult, refresh: () => onSaved?.(), pending: entries, total, version: data, busy,
    disabled: !opts.canRecordAttempts || !!store.error || !store.fresh || !store.current || !data ||
      !!caller && !callers.some(person => person.key === caller),
  });
  useEffect(() => {
    if (all.current) all.current.indeterminate = selected > 0 && selected < entries.length;
  });
  // 페이지를 넘기면 선택을 유지하되, 같은 페이지를 갱신할 때는 이전 선택을 버린다.
  useEffect(() => {
    if (!data || store.loading || !store.current) return;
    if (previousPage.current === data.page) setPicked(new Map());
    previousPage.current = data.page;
    if (caller && !data.pendingCallers.some(person => person.key === caller)) onCaller('');
  }, [data, caller, onCaller, store]);
  function toggle(items: Entry[], checked: boolean) {
    setPicked(old => {
      const next = new Map(old);
      for (const item of items) if (checked) next.set(item.row.id, item); else next.delete(item.row.id);
      return next;
    });
  }
  function changeFilter(key: string, value = '') {
    setPicked(new Map()); setDraft(value); onSearch(value); onCaller(key);
    if (key === caller && value === search) void store.load();
  }
  async function apply(member?: MemberOption, one?: Entry) {
    if (!onChange || !writable || busy || !store.current) return;
    const selection = one ? [one] : [...picked.values()];
    if (!selection.length) return;
    if (member && selection.some(({ row }) => row.assignmentDuplicate)) return toast(DUPLICATE_ASSIGNMENT_MESSAGE, 'warn');
    const chosen = selection.filter(({ round }) => !member || round.callerEmployeeId !== member.id);
    if (!chosen.length) return toast('이미 같은 콜링자에게 배분된 건입니다.', 'info');
    const skip = selection.length - chosen.length;
    const what = one ? `${one.row.targetName || '이름 없음'} · ${one.round.code}차` : `선택한 ${chosen.length}건`;
    const who = member && [member.name, member.group].filter(Boolean).join(' · ');
    const question = member
      ? `${what}의 콜링자를 ${who} 님으로 변경할까요?\n현재 차수는 유지됩니다.${skip ? '\n이미 같은 담당자인 ' + skip + '건은 제외합니다.' : ''}`
      : `${what}의 배분을 취소할까요?\n현재 차수의 담당만 해제됩니다. 취소 이력은 남지 않습니다.`;
    if (!window.confirm(question)) return;
    const changes = chosen.map(({ row, round }) => assignmentChange(row, round.code, member?.id as never, !!member));
    setPicked(new Map());
    await store.changePending(() => onChange(changes, member?.name));
  }

  return <section ref={result.root} className="panel pending-calls" aria-label="배분 후 미진행 목록" aria-busy={busy}>
    <header>
      <div><h3>콜링자별 미진행</h3>
        <small className="muted">배분일 전체 · 현재 차수에 결과가 없는 건</small></div>
      <form onSubmit={event => { event.preventDefault(); changeFilter(caller, draft.trim()); }}>
        <input type="search" aria-label="미진행 검색" placeholder="대상자, 콜링자, 인도자" maxLength={100} value={draft} disabled={store.saving} onChange={event => setDraft(event.target.value)} />
        <Button type="submit" look="small" disabled={busy}>검색</Button>
        {search && <Button look="small" disabled={busy} onClick={() => changeFilter(caller)}>초기화</Button>}
      </form>
    </header>
    {data && <div className="pending-people" role="group" aria-label="콜링자별 미진행 건수">
      <button type="button" disabled={busy} aria-pressed={!caller} onClick={() => changeFilter('')}>전체 <b>{data.pendingTotal}건</b></button>
      {callers.map(person => <button key={person.key} type="button" disabled={busy} aria-pressed={caller === person.key}
        onClick={() => changeFilter(person.key)}>{person.name || '담당자 미표시'} <b>{person.count}건</b></button>)}
    </div>}
    {busy ? <Notice>{store.saving ? '선택한 배분을 변경하고 있습니다.' : '미진행 건을 조회하고 있습니다.'}</Notice> :
      !store.fresh || store.error ? null : !entries.length ?
      <Notice>{search ? '검색 조건에 맞는 미진행 건이 없습니다.' : '배분 후 미진행인 건이 없습니다.'}</Notice> : <>
      <div className="pending-select">
        {writable && <label><input type="checkbox" ref={all} checked={selected === entries.length} onChange={e => toggle(entries, e.target.checked)} />
          {pages > 1 ? '이 페이지 전체 선택' : '전체 선택'}</label>}
        <small className="muted">조회 {total.toLocaleString('ko-KR')}건</small>
      </div>
      <ul className="pending-call-list">{entries.map(({ row, round }) => {
        const code = String(round.code), checked = picked.has(row.id), phone = displayPhone(row);
        const canRecord = opts.canRecordAttempts && !!round.callerName;
        return <li key={row.id} className={checked ? 'is-picked' : ''}>
          <div className="pending-identity">
            {writable && <label><input type="checkbox" aria-label={`${row.targetName} ${code}차 선택`} checked={checked}
              onChange={event => toggle([{ row, round }], event.target.checked)} /></label>}
            <div className="pending-target"><button type="button" aria-haspopup="dialog" onClick={() => setTarget({ row, round })}>{row.targetName || '이름 없음'}</button>
              {row.assignmentDuplicate && <small>중복 의심 · 콜링자 변경 불가</small>}
              {phone && <small className="pending-phone">{phone}</small>}
              <small className="muted">{[districtName(row), row.introducerName && '인도자 ' + row.introducerName].filter(Boolean).join(' · ')}</small></div>
          </div>
          <div className="pending-caller"><b>{code}차</b><strong>{round.callerName || '담당자 미표시'}</strong></div>
          <span className="pending-date muted">배분일 {round.assignedAt ? koreaDay(new Date(round.assignedAt)) : '미상'}</span>
          {(canRecord || writable) && <div className="pending-actions">
            {canRecord && <Button look="small primary" aria-haspopup="dialog" onClick={e => void result.open(row, code, e.currentTarget)}>결과 입력</Button>}
            {writable && <>
              <Button look="small" disabled={row.assignmentDuplicate} aria-haspopup="dialog" onClick={() => setChoosing({ one: { row, round } })}>콜링자 변경</Button>
              <Button look="small danger" onClick={() => void apply(undefined, { row, round })}>배분 취소</Button>
            </>}
          </div>}
        </li>;
      })}</ul>
    </>}
    <TablePagination page={page} pages={pages} label="미진행 목록 페이지" busy={busy} onPage={setPage} />
    {writable && !busy && picked.size > 0 && <div className="cd-sticky pending-bulk" role="region" aria-label="미진행 일괄 변경">
      <button type="button" className="pending-clear" aria-label={`선택 ${picked.size}건 해제`} onClick={() => setPicked(new Map())}>{picked.size}건 선택 ×</button>
      <Button look="small danger" onClick={() => void apply()}>배분 취소</Button>
      <Button look="small primary" disabled={hasDuplicate} title={hasDuplicate ? DUPLICATE_ASSIGNMENT_MESSAGE : undefined} aria-haspopup="dialog" onClick={() => setChoosing({})}>콜링자 변경</Button>
    </div>}
    {choosing && <MemberPicker compact title="새 콜링자 선택" selected={choosing.one?.round.callerEmployeeId} emptyLabel="" queryKey={['calling-members', base]}
      load={members} onClose={() => setChoosing(null)} onSelect={member => { if (member.id) void apply(member, choosing.one); }} />}
    {target && <TargetDialog base={base} item={target} districtName={districtName} onClose={() => setTarget(null)} />}
  </section>;
}
