import '@legacy-css/identity-admin.css';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { errorMessage } from '../../api/client';
import { Badge, Button, Field, LoadError, Notice, Select, type Option } from '../../components/ui/basic';
import { DataTable, type Column } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { useViewState } from '../../lib/viewState';
import type { ReportQuery } from '../../hooks/useData';
import type { Row } from '../../types/common';

export const normalize = (value: unknown) => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('ko-KR');
export const actionLabels: Record<string, string> = { access: '접근', read: '조회', write: '저장', export: '내보내기' };
export const StateBadge = ({ active }: { active: boolean }) => <Badge kind={active ? 'ok' : 'error'}>{active ? '사용' : '비활성'}</Badge>;
export function AdminStatus({ queries, children }: { queries: ReportQuery<unknown>[]; children: ReactNode }) {
  const failed = queries.find(query => query.error);
  const busy = queries.some(query => query.fetching || query.data === undefined);
  return <>
    {failed ? <LoadError error={failed.error} retry={failed.reload} previous={failed.data !== undefined} />
      : busy && <Notice>관리 항목을 불러오는 중입니다.</Notice>}
    <div style={{ display: 'contents' }} inert={busy || !!failed}>{children}</div>
  </>;
}

/** 검색·상태·패키지 조건으로 좁히는 관리 목록. */
export function Directory({ program, entity, rows, fields, columns, addLabel, onAdd, groups }: { program: string; entity: '계정' | '프로그램'; rows: Row[]; fields: (row: Row) => unknown[]; columns: Column<Row>[]; addLabel: string; onAdd: () => void; groups?: Option[] }) {
  const [filter, setFilter] = useViewState(program, 'identity.filters', { search: '', active: '', group: '' }), set = (patch: Partial<typeof filter>) => setFilter({ ...filter, ...patch });
  const terms = normalize(filter.search).split(/\s+/u).filter(Boolean), unit = entity === '계정' ? '개' : '건', group = groups?.some(option => option[0] === filter.group) ? filter.group : '';
  const found = rows.filter(row => { const text = fields(row).map(normalize).join(' '); return terms.every(term => text.includes(term)) && (!filter.active || row.active === (filter.active === 'active')) && (!group || (row.packageIds || [row.packageId]).includes(group)); });
  return <section className="identity-directory" aria-label={entity + ' 목록'}><div className="panel identity-search" role="search" aria-label={entity + ' 목록 검색'}>
    <Field label={entity + ' 검색'}><input type="search" placeholder={entity === '계정' ? '로그인 ID, 표시명, 패키지' : '이름, ID, 메뉴 경로'} value={filter.search} onChange={event => set({ search: event.target.value })} /></Field>
    <Field label="상태"><Select value={filter.active} options={[['', '전체 상태'], ['active', '사용'], ['inactive', '비활성']]} onValue={active => set({ active })} /></Field>
    {groups && <Field label="권한 패키지"><Select value={group} options={[['', '전체 패키지'], ...groups]} onValue={value => set({ group: value })} /></Field>}<Button look="primary" className="identity-add" icon="plus" onClick={onAdd}>{addLabel}</Button></div>
    <p className="muted identity-search-count" role="status">{found.length.toLocaleString('ko-KR')}{unit} / 전체 {rows.length.toLocaleString('ko-KR')}{unit}</p>
    <DataTable<Row> id={program + '.directory'} label="자료 표" className="identity-list" mobileCards columns={columns} rows={found} rowKey={row => row.id ?? row.programId} empty={rows.length ? '검색 조건에 해당하는 항목이 없습니다.' : `등록된 ${entity}이 없습니다.`} /></section>;
}

export function AdminDialog({ title, children, submitLabel = '저장', task, success, onDone, onClose }: { title: string; children: ReactNode; submitLabel?: string; task: (form: HTMLFormElement) => Promise<unknown>; success: string; onDone: () => void; onClose: () => void }) {
  const id = useId(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget, pending = task(form);
    setBusy(true); setError('');
    try { await pending; toast(success, 'ok'); onDone(); onClose(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); }
  }
  return <Dialog onClose={onClose} locked={busy} className="panel identity-dialog" labelledBy={id}><h3 id={id}>{title}</h3><form onSubmit={submit}><fieldset className="identity-dialog-fields" disabled={busy}>{children}
    <div className="actions identity-dialog-actions"><Button look="primary" type="submit">{busy ? '처리 중…' : submitLabel}</Button><Button onClick={onClose}>취소</Button></div></fieldset>{error && <Notice kind="error">{error}</Notice>}</form></Dialog>;
}
