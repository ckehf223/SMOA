import { useState } from 'react';
import { api } from '../../api/client';
import { Editor, formValues } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { FilterForm, ReportStatus, column } from '../../components/report/Report';
import { Button, Field, Select } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useProgram } from '../../hooks/useSession';
import { anyText } from '../../lib/text';
import type { Row } from '../../types/common';
import { Choice } from './Organization';

const endpoint = '/api/programs/codes/data/items', itemUrl = (row: Row) => `${endpoint}/${encodeURIComponent(row.groupCode)}/${encodeURIComponent(row.code)}`;

export default function Codes() {
  const { permission } = useProgram(), filters = useFilters('codes', 'filters', { group: '', q: '' }), { draft, applied } = filters, query = useReport<Row>('/api/programs/codes/data/list'), { data } = query;
  const [editing, setEditing] = useState<{ row: Row | null; remove?: boolean } | null>(null), close = () => setEditing(null), names = new Map<string, string>((data?.groups ?? []).map((row: Row) => [row.code, row.name]));
  const items = ((data?.items ?? []) as Row[]).filter(row => (!applied.group || row.groupCode === applied.group) && anyText({ ...row, groupName: names.get(row.groupCode) }, applied.q, ['name', 'code', 'groupCode', 'groupName']));
  const pick = (group: string) => filters.submit({ group }), row = editing?.row;
  return <Page><section className="panel business-filters"><FilterForm filters={filters} query={query}><Field label="코드 그룹"><Select value={draft.group} options={[['', '전체 그룹'], ...names]} onValue={group => filters.set({ group })} /></Field>
    <Field label="검색"><input type="search" placeholder="코드, 코드명" value={draft.q} onChange={event => filters.set({ q: event.target.value })} /></Field><Button look="primary" type="submit" disabled={query.fetching}>조회</Button><Button look="ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>초기화</Button></FilterForm></section>
    <ReportStatus query={query} />{data && <section className="panel business-results" aria-busy={query.fetching} inert={query.fetching || query.stale}><div className="directory-layout"><nav className="panel directory-tree" aria-label="코드 그룹"><h3>코드 그룹</h3><Choice glyph="grid" label="전체 그룹" selected={!applied.group} onPick={() => pick('')} />
      {data.groups.map((group: Row) => <Choice key={group.code} glyph="file" label={group.name} detail={`${group.code} · ${group.useInd === 'Y' || group.active === true ? '사용' : '미사용'}`} selected={applied.group === group.code} onPick={() => pick(group.code)} />)}</nav>
      <section className="panel directory-detail"><DataTable<Row> actionsLast id="codes.items" label="공통코드" title={`${names.get(applied.group) || '공통코드'} (${items.length}건)`} actions={permission.write && <Button look="primary" onClick={() => setEditing({ row: null })}>공통코드 추가</Button>} rows={items} rowKey={item => item.groupCode + '|' + item.code}
        columns={[column('groupCode', '그룹', item => names.get(item.groupCode) || item.groupCode), column('code', '코드'), column('name', '코드명'), column('sortOrder', '표시 순서'), ...(permission.write ? [column<Row>('actions', '관리', item => <div className="actions"><Button look="small" onClick={() => setEditing({ row: item })}>수정</Button><Button look="small danger" onClick={() => setEditing({ row: item, remove: true })}>삭제</Button></div>, { sort: false })] : [])]} /></section></div></section>}
    {editing?.remove && row && <Editor title="공통코드 삭제" submitText="삭제" busyText="삭제 중…" successText="삭제되었습니다." onClose={close} onSaved={query.reload} onSave={() => api.write('DELETE', `${itemUrl(row)}?version=${encodeURIComponent(row.version)}`)}><p>{row.groupCode} / {row.code} · {row.name} 코드를 삭제하시겠습니까? 업무 자료에서 사용 중인 코드는 삭제할 수 없습니다.</p></Editor>}
    {editing && !editing.remove && <Editor title={row ? '공통코드 수정' : '공통코드 추가'} onClose={close} onSaved={query.reload} onSave={form => { const values = formValues(form), body = { ...values, sortOrder: Number(values.sortOrder), version: row?.version }; return row ? api.write('PUT', itemUrl(row), body) : api.write('POST', endpoint, body); }}>
      <Field label="그룹 코드"><input name="groupCode" defaultValue={row?.groupCode || applied.group} required maxLength={60} readOnly={!!row} /></Field><Field label="코드"><input name="code" defaultValue={row?.code} required maxLength={60} readOnly={!!row} /></Field>
      <Field label="코드명"><input name="name" defaultValue={row?.name} required maxLength={100} /></Field><Field label="표시 순서"><input name="sortOrder" type="number" min={0} step={1} defaultValue={row?.sortOrder ?? 0} required /></Field></Editor>}</Page>;
}
