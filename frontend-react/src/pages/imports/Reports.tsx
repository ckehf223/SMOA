import '@legacy-css/desktop-imports.css';
import '@legacy-css/reports-view.css';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { api, errorMessage } from '../../api/client';
import { Page } from '../../components/layout/Page';
import { PageActions } from '../../components/ui/PageActions';
import { Button, Field, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { useBoot, useCalendar } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useProgram } from '../../hooks/useSession';
import { adjacentWeek, calendarPeriod, type PeriodKind } from '../../lib/dates';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Me } from '../../types/auth';
import type { Row } from '../../types/common';

const pcTemplates = [['pc-organization', '지역·구역', '지역구역'], ['pc-member', '활동자 명부', '활동자명부'], ['pc-activity', '활동기록', '활동기록'], ['pc-finding', '찾기건', '찾기건']] as const;
const webTemplates = [['clean-input', '일보 정리본', '일보정리본'], ['timed-input', '활동 기록', '활동기록-회차별']] as const;
const templates = [...pcTemplates, ...webTemplates];
export function permitted(me: Me, id: string, capability: 'read' | 'write' | 'export' = 'read') { const grant = me.permissions[id]; return !!(grant?.access && grant.read && grant[capability] && me.menus.some(menu => menu.programId === id)); }

function FileDialog({ title, submit, onSubmit, onClose, children }: { title: string; submit?: string; onSubmit?: () => Promise<unknown>; onClose: () => void; children: ReactNode }) {
  const id = useId(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function send(event: FormEvent) { event.preventDefault(); if (!onSubmit || busy) return; setBusy(true); setError(''); try { await onSubmit(); onClose(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); } }
  return <Dialog className="file-dialog" labelledBy={id} locked={busy} onClose={onClose}><form onSubmit={event => void send(event)}><header className="file-dialog-head"><h2 id={id}>{title}</h2><button type="button" className="btn file-dialog-close" aria-label="닫기" disabled={busy} onClick={onClose}><Icon name="close" /></button></header>
    <div className="file-dialog-body">{children}<div aria-live="polite">{error && <Notice kind="error">{error}</Notice>}</div></div><footer className="file-dialog-foot"><Button disabled={busy} onClick={onClose}>취소</Button>{submit && <button type="submit" className="btn primary" disabled={busy}><Icon name="check" />{submit}</button>}</footer></form></Dialog>;
}
export function TemplateDialog({ available, onClose }: { available?: ReadonlySet<string>; onClose: () => void }) {
  const { programId } = useProgram(), usable = (list: readonly (readonly [string, string, string])[]) => list.filter(([id]) => !available || available.has(id)), first = usable(templates), [id, setId] = useState(first.some(([key]) => key === 'pc-activity') ? 'pc-activity' : first[0]?.[0] ?? '');
  const group = (label: string, list: typeof pcTemplates | typeof webTemplates) => usable(list).length > 0 && <optgroup label={label}>{usable(list).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</optgroup>;
  return <FileDialog title="개별 엑셀 입력 양식" submit="양식 저장" onClose={onClose} onSubmit={() => api.download((programId === 'daily' ? '/api/programs/daily/export/templates/' : '/api/programs/reports/export/') + id + '.xlsx', `SMOA-${templates.find(([key]) => key === id)![2]}-입력양식.xlsx`)}>
    <Field label="입력할 데이터"><select data-autofocus="" value={id} onChange={event => setId(event.target.value)}>{group('PC 개별 입력 양식', pcTemplates)}{group('웹 가져오기 양식', webTemplates)}</select></Field><p className="muted">{id.startsWith('pc-') ? 'PC 프로그램의 개별 엑셀 입력에 사용하는 양식입니다. 웹에 반영할 파일은 웹 가져오기 양식을 선택하세요.' : '웹에서 엑셀 가져오기를 눌러 작성한 파일을 선택하고, 미리보기를 확인한 뒤 반영하세요.'}</p></FileDialog>;
}

interface Output { label: string; program: string; endpoint: string; dimension?: string }
const outputs: Output[] = [{ label: '대상자 상세', program: 'people', endpoint: 'export/items.xlsx' }, { label: '활동 상세', program: 'daily', endpoint: 'export/analysis.xlsx' }, { label: '구역별 실적', program: 'regionData', endpoint: 'export' }, { label: '구역별 단계 신규·보유', program: 'stages', endpoint: 'export/period.xlsx' },
  ...[['일별 활동', '일자별'], ['사람별 활동', '개인별'], ['반별 현황', '반별'], ['시간대별 활동', '시간대별']].map(([label, dimension]) => ({ label, dimension, program: 'daily', endpoint: 'export/analysis.xlsx' }))];
interface FileFilters extends Record<string, string> { q: string; basis: string; from: string; to: string; classification2: string; status: string; className: string; employment: string }
function matches({ program }: Output, filters: FileFilters) {
  if (filters.basis === 'activity' && !['daily', 'regionData'].includes(program) || filters.basis === 'transition' && program !== 'stages') return false;
  return !((filters.q || filters.status) && program !== 'people' || (filters.classification2 || filters.className || filters.employment) && program !== 'regionData');
}
function OutputDialog({ outputs: all, filters, onClose }: { outputs: Output[]; filters: FileFilters; onClose: () => void }) {
  const choices = all.filter(output => matches(output, filters)), [label, setLabel] = useState(choices[0]?.label ?? '');
  if (!choices.length) return <FileDialog title="엑셀 보고서 만들기" onClose={onClose}><Notice>선택한 조건을 함께 지원하는 출력 양식이 없습니다. 검색 조건을 조정해 주세요.</Notice></FileDialog>;
  async function save() {
    const { program, endpoint, dimension } = choices.find(output => output.label === label)!, { from, to, basis: _basis, ...rest } = filters, people = program === 'people';
    if (from && to && from > to) throw new Error('종료일을 시작일 이후로 선택하세요.');
    await api.download(`/api/programs/${program}/${endpoint}` + queryString({ [people ? 'foundFrom' : 'from']: from, [people ? 'foundTo' : 'to']: to, ...rest, allPeriod: program === 'regionData' && !from && !to ? 'true' : '', dimension }), `SMOA-${label}.xlsx`);
  }
  return <FileDialog title="엑셀 보고서 만들기" submit="엑셀 저장" onSubmit={save} onClose={onClose}><Field label="출력 양식"><Select data-autofocus="" value={label} onValue={setLabel} options={choices.map(output => output.label)} /></Field><Notice>{`${filters.from || '전체'} ~ ${filters.to || '전체'} · 현재 검색 조건`}</Notice><label className="file-check"><input type="checkbox" required />일반 엑셀은 암호화되지 않음을 확인했습니다.</label></FileDialog>;
}
const Panel = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => <section className="panel file-panel"><header className="file-panel-head"><h2>{title}</h2><p>{description}</p></header><div className="file-panel-body">{children}</div></section>;

/** 입력 양식과 엑셀 보고서. 조회 조건은 엑셀 보고서를 만들 때만 쓴다. */
export default function Reports() {
  const { me, permission } = useProgram(), entries = useBoot<Row[]>('/api/programs/reports/templates'), { weekStart, today } = useCalendar(), url = useTabSearch(), available = new Set<string>(entries.map(({ id }) => id));
  const [from, to] = calendarPeriod('week', weekStart, today), blank: FileFilters = { q: '', basis: 'registered', from, to, classification2: '', status: '', className: '', employment: '' }, routed = Object.fromEntries([...url].filter(([key]) => key in blank)), { draft, set } = useFilters('reports', 'file.filters', blank, Object.keys(routed).length ? routed : null), [more, setMore] = useViewState('reports', 'file.more', false);
  const [dialog, setDialog] = useState<'' | 'template' | 'output' | 'import'>(''), canTemplate = permission.export && templates.some(([id]) => available.has(id)), canImport = permitted(me, 'daily', 'write'), canTime = canImport && permitted(me, 'activities', 'write'), usable = permission.export ? outputs.filter(({ program }) => permitted(me, program, 'export')) : [];
  const text = (key: 'className' | 'employment', label: string, placeholder: string) => <Field label={label}><input type="text" placeholder={placeholder} value={draft[key]} onChange={event => set({ [key]: event.target.value })} /></Field>, period = (label: string, kind: PeriodKind) => <Button key={label} onClick={() => { const [start, end] = calendarPeriod(kind, weekStart, today); set({ from: start, to: end }); }}>{label}</Button>;
  const week = (step: number, label: string) => <Button look="small" onClick={() => { const [start, end] = adjacentWeek(draft.from, draft.to, step, weekStart, today); set({ from: start, to: end }); }}>{label}</Button>, clean = <ProgramLink className="btn" to="daily" query={{ import: 'clean' }}><Icon name="upload" />일보 정리본 가져오기</ProgramLink>, close = () => setDialog('');
  return <Page bodyClass="report-view">{canTemplate && <PageActions><Button look="primary" icon="download" onClick={() => setDialog('template')}>입력 템플릿</Button></PageActions>}<div className="desktop-imports">
    {usable.length > 0 && <section className="file-filter-panel" aria-label="검색 조건"><div className="file-filter-main"><input type="search" aria-label="통합 검색" placeholder="대상자 이름, 인도자 검색" value={draft.q} onChange={event => set({ q: event.target.value })} /><Select aria-label="기간 기준" value={draft.basis} onValue={basis => set({ basis })} options={[['registered', '등록일 기준'], ['activity', '활동일 기준'], ['transition', '단계 변경일']]} />
        <div className="file-filter-dates"><DateInput label="시작일" value={draft.from} max={draft.to} onChange={value => set({ from: value })} /><span aria-hidden="true">—</span><DateInput label="종료일" value={draft.to} min={draft.from} onChange={value => set({ to: value })} /></div><Field label="분류2"><Select value={draft.classification2} onValue={classification2 => set({ classification2 })} options={[['', '전체 분류'], '노방', '소셜링', '온라인', '세미나', '기타', ['__unclassified__', '미입력']]} /></Field><Button icon="filter" aria-controls="file-filter-more" aria-expanded={more} onClick={() => setMore(!more)}>상세 조건</Button></div>
      <div id="file-filter-more" className="file-filter-more" hidden={!more}><Field label="진행 상태"><Select value={draft.status} onValue={status => set({ status })} options={[['', '전체'], ['active', '진행'], ['dropped', '탈락']]} /></Field>{text('className', '반', '전체 반')}{text('employment', '직업 구분', '전체 직업 구분')}</div>
      <div className="file-filter-foot">{week(-1, '이전 주')}{week(1, '다음 주')}{period('어제', 'yesterday')}{period('오늘', 'today')}{period('금주', 'week')}{period('금월', 'month')}{period('전체', 'all')}<Button onClick={() => set(blank)}>조건 초기화</Button><span className="file-filter-hint">선택한 조건에 맞는 출력 양식을 엑셀 보고서 만들기에서 선택하세요.</span></div></section>}
    <Panel title="활동·찾기 일보 변환" description="구역 일보를 붙여넣고 활동자, 찾기, 업데이트, 활동자보고를 엑셀로 저장합니다."><div className="actions"><ProgramLink className="btn primary" to="daily">일보 변환 열기</ProgramLink>{canImport && clean}{canTemplate && <Button onClick={() => setDialog('template')}>활동·찾기 빈 양식</Button>}</div></Panel>
    <div className="file-panel-grid"><Panel title="데이터별 개별 엑셀 입력" description="활동자 명부와 활동·찾기 기록을 각각 가져옵니다."><p className="muted">활동자 명부를 먼저 등록한 뒤 활동기록과 찾기건을 별도 파일로 입력하세요.</p><div className="actions">{canTemplate && <Button look="primary" icon="download" onClick={() => setDialog('template')}>입력 템플릿 받기</Button>}{canImport && <Button icon="upload" onClick={() => setDialog('import')}>엑셀 가져오기</Button>}</div><Notice>웹에서는 일보 정리본과 활동 기록 엑셀을 가져옵니다. 미리보기에서 오류와 변경 건수를 확인한 뒤 반영하세요.</Notice></Panel>
      <Panel title="필요한 모양으로 내보내기" description="선택한 기간과 조회 권한이 보고서에 적용됩니다."><p className="muted">대상자 상세, 활동 상세, 구역별 실적 또는 일별·사람별·반별·시간대별 보고서를 선택하세요.</p>{usable.length > 0 && <div className="actions"><Button look="primary" icon="download" onClick={() => setDialog('output')}>엑셀 보고서 만들기</Button></div>}<Notice kind="warn">일반 엑셀 보고서는 암호화되지 않습니다.</Notice></Panel>
      <Panel title="암호화 파일로 공유 · 백업" description="데이터, 단계 설정, 목표, 사용자 항목, 이력 포함"><p className="muted">PC 자료실의 암호화 공유 파일(.cddshare)은 데스크톱 SMOA에서 만들고 엽니다. 웹 자료는 계정에 배정된 권한으로 서버에서 조회합니다.</p></Panel>
      <Panel title="입력된 구역 일계 대조" description="같은 기간·구역 조건의 실적을 확인합니다."><p className="muted">구역별 일보에서 구역과 기준일을 선택해 일일 신규 데이터와 주간·월간 실적을 확인하세요.</p><div className="actions"><ProgramLink className="btn" to="districtDailyReport">구역별 일보 열기</ProgramLink></div></Panel></div></div>
    {dialog === 'template' && <TemplateDialog available={available} onClose={close} />}{dialog === 'output' && <OutputDialog outputs={usable} filters={{ ...draft, q: draft.q.trim(), className: draft.className.trim(), employment: draft.employment.trim() }} onClose={close} />}{dialog === 'import' && <FileDialog title="엑셀 가져오기" onClose={close}><p>가져올 파일의 종류를 선택하세요.</p><div className="actions">{clean}{canTime && <ProgramLink className="btn" to="daily" query={{ import: 'activity' }}><Icon name="upload" />활동 기록 엑셀 가져오기</ProgramLink>}</div></FileDialog>}</Page>;
}
