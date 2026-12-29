import { useState } from 'react';
import { api } from '../../api/client';
import { Page } from '../../components/layout/Page';
import { column } from '../../components/report/Report';
import { Badge, Button, Field, Select } from '../../components/ui/basic';
import { Icon } from '../../components/ui/Icon';
import { useReport } from '../../hooks/useData';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import { MenuEditor } from './MenuEditor';
import { actionLabels, AdminDialog, AdminStatus, Directory, StateBadge } from './shared';

const base = '/api/admin/programs';
export default function Programs() {
  const programs = useReport<Row[]>(base), layout = useReport<Row>('/api/admin/menu-layout'), modules = useReport<Row[]>('/api/admin/modules');
  const [view, setView] = useViewState('programs', 'identity.view', 'layout'), [editing, setEditing] = useState<{ program: Row | null; group: string } | null>(null), reload = () => { programs.reload(); layout.reload(); };
  const places = new Map<string, Row>((layout.data?.placements ?? []).map((item: Row) => [item.programId, item])), path = (row: Row) => places.get(row.programId)?.group || '최상위';
  return <Page bodyClass="identity-admin"><AdminStatus queries={[programs, layout, modules]}>{programs.data && layout.data && modules.data && <><div className="actions menu-edit-tabs" role="group" aria-label="관리 화면 선택">{([['layout', '메뉴 배치', 'flow'], ['programs', '프로그램 정보', 'file']] as const).map(([key, label, glyph]) => <Button key={key} look={view === key ? 'primary small' : 'small'} aria-pressed={view === key} onClick={() => setView(key)}><Icon name={glyph} />{label}</Button>)}</div>
    {view === 'layout' ? <MenuEditor programs={programs.data} layout={layout.data} reload={reload} addProgram={group => setEditing({ program: null, group })} editProgram={id => setEditing({ program: programs.data!.find(item => item.programId === id) ?? null, group: '' })} /> : <>
      <details className="panel identity-help"><summary>프로그램 등록 준비</summary><p>백엔드 ModulesConfig와 프런트엔드 modules.js에 모듈을 등록하고 frontend/pages에 페이지를 추가하세요. 프로그램 ID는 등록 후 변경할 수 없습니다.</p></details>
      <Directory program="programs" entity="프로그램" rows={programs.data} fields={row => [row.programId, row.name, row.moduleId, row.pagePath, path(row)]} addLabel="프로그램 등록" onAdd={() => setEditing({ program: null, group: '' })} columns={[column('name', '이름', undefined, { className: 'mobile-record-primary' }), column('programId', 'ID'), column('path', '메뉴 경로', path), column('moduleId', '모듈'), column('pagePath', '페이지'),
        column('actions', '동작', row => ['access', ...row.actions].map(key => actionLabels[key]).join(', ')), column('sortOrder', '순서', row => places.get(row.programId)?.sortOrder ?? row.sortOrder), column('active', '상태', row => <span><StateBadge active={row.active} /> <Badge kind={row.moduleConnected ? 'ok' : 'warn'}>{row.moduleConnected ? '데이터 연결' : '연결 준비 중'}</Badge></span>),
        column('manage', '관리', row => <Button look="small" aria-label={row.name + ' 수정'} onClick={() => setEditing({ program: row, group: '' })}>수정</Button>, { sort: false })]} /></>}
    {editing && <ProgramForm {...editing} modules={modules.data} inLayout={view === 'layout'} onClose={() => setEditing(null)} onDone={reload} />}</>}</AdminStatus></Page>;
}
function ProgramForm({ program, group, modules, inLayout, onClose, onDone }: { program: Row | null; group: string; modules: Row[]; inLayout: boolean; onClose: () => void; onDone: () => void }) {
  return <AdminDialog title={program ? `프로그램 수정 · ${program.name}` : '프로그램 등록'} success="프로그램을 저장했습니다." onClose={onClose} onDone={onDone} task={async form => { const data = new FormData(form), text = (key: string) => String(data.get(key) ?? '');
    const body = { name: text('name'), pagePath: text('pagePath'), moduleId: text('moduleId'), actions: data.getAll('actions'), active: data.has('active') || !!(program?.superAdminOnly && program.active) };
    return program ? api.write('PATCH', `${base}/${encodeURIComponent(program.programId)}`, body) : api.write('POST', base, { programId: text('programId').trim(), group, category: 'BUSINESS', ...body }); }}>
    {!program && inLayout && <p className="muted">추가 위치 · {group || '최상위'}</p>}<div className="grid2"><Field label="프로그램 ID"><input name="programId" maxLength={64} defaultValue={program?.programId} disabled={!!program} /></Field><Field label="이름"><input name="name" maxLength={50} defaultValue={program?.name} autoFocus /></Field><Field label="페이지 경로"><input name="pagePath" maxLength={100} defaultValue={program?.pagePath || '/pages/'} /></Field>
      <Field label="모듈"><Select name="moduleId" defaultValue={program?.moduleId} options={modules.map(item => [item.moduleId, `${item.moduleId} — ${item.title}`] as const)} /></Field></div><div className="check-list">{['read', 'write', 'export'].map(key => <label key={key}><input type="checkbox" name="actions" value={key} defaultChecked={program ? program.actions.includes(key) : key === 'read'} /> {actionLabels[key]}</label>)}
      <label><input type="checkbox" name="active" defaultChecked={program ? program.active : true} disabled={program?.superAdminOnly} /> 사용(활성)</label></div></AdminDialog>;
}
