import { useState, type ReactNode } from 'react';
import { Reorganization } from './Reorganization';
import { api } from '../../api/client';
import { Editor, formValues } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { ExportButton, FilterForm, ReportStatus, column } from '../../components/report/Report';
import { Button, Field, Select, type Option } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useMe, useProgram } from '../../hooks/useSession';
import { shiftDay, todayInSeoul } from '../../lib/dates';
import { districtKey, districtName, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { District, Row } from '../../types/common';

const base = '/api/programs/organization', isoDate = (value: unknown) => String(value || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const codeMap = (data: Row, group: string) => new Map<string, string>((data.memberCodes || []).filter((row: Row) => row.groupCode === group).map((row: Row) => [row.code, row.name]));
export const Choice = ({ selected, glyph, label, detail, onPick }: { selected: boolean; glyph: string; label: ReactNode; detail?: ReactNode; onPick: () => void }) => <button type="button" className="directory-choice" aria-pressed={selected} onClick={onPick}><Icon name={glyph} /><span><strong>{label}</strong>{detail && <small>{detail}</small>}</span></button>;

/** 기준일에 유효한 소속으로 명부를 조회한다. 기준일은 화면을 새로 열 때마다 오늘로 시작한다. */
export default function Organization() {
  const { permission } = useProgram(), me = useMe(), today = todayInSeoul(), filters = useFilters('organization', 'filters', { region: '', district: '', asOf: today, q: '' }), { draft, applied } = filters;
  const [started] = useState(() => { filters.set({ asOf: today }); return true; });
  const scoped = me.dataScope?.type === 'ORG' ? me.dataScope.districts : null, allowed = (district: string) => !district || !scoped || scoped.some(row => districtKey(row) === district);
  const params = queryString({ regionFilter: scoped && !scoped.some(row => row.regionCode === applied.region) ? '' : applied.region, ...splitDistrict(allowed(applied.district) ? applied.district : ''), asOf: started && applied.asOf, q: applied.q });
  const query = useReport<Row>(base + '/data/list' + params), { data } = query, [editing, setEditing] = useState<{ row: Row; add: boolean } | null>(null);
  const pick = (region: string, district = '') => { if (!filters.submit({ region, district })) query.reload(); };
  const [planning, setPlanning] = useState(false);
  const canPlan = permission.write && data?.canReorganize;
  if (planning && canPlan && data) return <Reorganization regions={data.regions} initialRegion={applied.region} onClose={saved => {
    setPlanning(false);
    if (saved && filters.submit({ district: '', q: '', asOf: todayInSeoul() })) return;
    query.reload();
  }} />;
  return <Page actions={<>{canPlan && <Button icon="flow" onClick={() => setPlanning(true)}>조직개편 관리</Button>}<ExportButton url={data ? base + '/export' + params : null} filename="organization.xlsx" disabled={query.fetching || query.stale} /></>}>
    <section className="panel business-filters"><FilterForm filters={filters} query={query} validate={() => draft.asOf ? '' : '기준일을 선택해 주세요.'}>
      <Field label="지역"><Select value={draft.region} options={[['', '전체 지역'], ...(data?.regions ?? []).map((row: Row) => [row.regionCode, row.name] as const)]} onValue={region => filters.set({ region, district: '' })} /></Field>
      <Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...(data?.districts ?? []).map((row: District) => [districtKey(row), districtName(row)] as const)]} onValue={district => filters.set({ district, ...(district ? { region: splitDistrict(district).regionCode } : {}) })} /></Field>
      <Field label="기준일"><DateInput label="기준일" value={draft.asOf} required onChange={asOf => filters.set({ asOf })} /></Field><Field label="검색"><input type="search" placeholder="이름, 구역, 반" value={draft.q} onChange={event => filters.set({ q: event.target.value })} /></Field>
      <Button look="primary" type="submit" disabled={query.fetching}>조회</Button><Button look="ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>초기화</Button></FilterForm></section>
    <ReportStatus query={query} />{data && <section className="panel business-results" aria-busy={query.fetching} inert={query.fetching || query.stale}><div className="directory-layout"><nav className="directory-tree panel" aria-label="조직 구조"><h3>조직 구조</h3><Choice glyph="grid" label="전체 조직" selected={!applied.district && !applied.region} onPick={() => pick('')} />
      {data.regions.map((region: Row) => { const districts = data.districts.filter((row: Row) => row.regionCode === region.regionCode); return <details key={region.regionCode} open><summary><Icon name="chevron" /><span><strong>{region.name}</strong><small>{region.regionCode} · {districts.length}개 구역</small></span></summary>
        <div className="directory-branches"><Choice glyph="grid" label={region.name + ' 전체'} selected={!applied.district && applied.region === region.regionCode} onPick={() => pick(region.regionCode)} />{districts.map((row: Row) => <Choice key={row.districtCode} glyph="flow" label={row.districtName} detail={row.districtCode} selected={applied.district === districtKey(row)} onPick={() => pick(row.regionCode, districtKey(row))} />)}</div></details>; })}</nav>
      <Roster data={data} filters={applied} canWrite={permission.write} open={(row, add = false) => setEditing({ row, add })} /></div></section>}
    {editing && data && <MemberEditor data={data} asOf={applied.asOf || today} district={applied.district} {...editing} onClose={() => setEditing(null)} onSaved={query.reload} />}</Page>;
}

function Roster({ data, filters, canWrite, open }: { data: Row; filters: { region: string; district: string; asOf: string }; canWrite: boolean; open: (row: Row, add?: boolean) => void }) {
  const classes = codeMap(data, 'PS02'), titles = codeMap(data, 'PS01'), jobs = codeMap(data, 'PS03'), selected = data.districts.find((row: Row) => districtKey(row) === filters.district), region = data.regions.find((row: Row) => row.regionCode === filters.region);
  return <div className="directory-detail"><section className="panel directory-summary"><Icon name="people" /><div><h3>{selected?.districtName || region?.name || '전체 구성원'}</h3><p className="muted">{selected ? `${selected.regionName} / ${selected.districtName}` : `${data.regions.length}개 지역 · ${data.districts.length}개 구역`}</p></div></section>
    <section className="panel organization-roster"><header className="organization-roster-head"><div><h3>구성원 명부</h3><p className="muted">{filters.asOf} 기준 · {data.members.length.toLocaleString('ko-KR')}명</p></div>{canWrite && <Button look="primary" icon="plus" onClick={() => open({})}>구성원 등록</Button>}</header>
      <DataTable<Row> id="organization.members" label="구성원 명부" mobileCards rows={data.members} rowKey={(row, index) => `${row.id}|${row.effectiveFrom}|${index}`} empty="기준일에 해당하는 구성원이 없습니다." columns={[column('name', '이름', undefined, { className: 'mobile-record-primary' }),
        ...(canWrite ? [column<Row>('actions', '관리', row => <div className="actions"><Button look="small" onClick={() => open(row)}>편집</Button><Button look="small" onClick={() => open(row, true)}>기간 추가</Button></div>, { sort: false })] : []),
        column('effectiveFrom', '사용 시작일', row => isoDate(row.effectiveFrom)), column('effectiveTo', '사용 종료일', row => isoDate(row.effectiveTo)), column('districtName', '소속', row => [row.regionName, row.districtName].filter(Boolean).join(' / ') || '미소속'),
        column('className', '반', row => classes.get(row.className) || row.className), column('title', '직책', row => titles.get(row.title) || row.title), column('job', '직업구분', row => jobs.get(row.job) || '미입력')]} /></section></div>;
}

function MemberEditor({ data, row, add, asOf, district, onClose, onSaved }: { data: Row; row: Row; add: boolean; asOf: string; district: string; onClose: () => void; onSaved: () => void }) {
  const original = isoDate(row.effectiveFrom), home = districtKey(row.id ? row : splitDistrict(district));
  const [start, setStart] = useState(add ? '' : original || asOf), [end, setEnd] = useState(add ? '9999-12-31' : isoDate(row.effectiveTo) || '9999-12-31'), [scope, setScope] = useState(home);
  const labels = codeMap(data, 'PS03'), known = [...labels].filter(([, label]) => ['전일자', '반일자', '직장인'].includes(label)), job = row.job && row.job !== '0' ? row.job as string : '';
  const jobs: Option[] = [['', '미입력'], ...known, ...(job && !known.some(([code]) => code === job) ? [[job, (labels.get(job) || job) + ' (기존 값)'] as const] : [])];
  const codeField = (name: string, label: string, options: Map<string, string>, value = '') => <Field label={label}>{options.size ? <Select name={name} defaultValue={value} options={[['', '미지정'], ...options, ...(value && !options.has(value) ? [[value, value + ' (기존 값)'] as const] : [])]} /> : <input name={name} defaultValue={value} maxLength={60} />}</Field>;
  function move(next: string) {
    setScope(next);
    if (!add && row.id && districtKey(row) !== next && start === original && original < asOf) { setStart(asOf); if (end < asOf) setEnd('9999-12-31'); }
  }
  return <Editor framed title={add ? '소속 기간 추가' : row.id ? '구성원 편집' : '구성원 등록'} onClose={onClose} onSaved={onSaved} onSave={form => { const body = { ...formValues(form), effectiveFrom: start, effectiveTo: end, ...(scope ? splitDistrict(scope) : {}), addPeriod: add, originalEffectiveFrom: original || null }; delete (body as Row).scope;
    return row.id ? api.write('PUT', `${base}/data/members/${encodeURIComponent(row.id)}`, { ...body, version: row.version }) : api.write('POST', base + '/data/members', body); }}>
    <Field label="이름"><input name="name" defaultValue={row.name} maxLength={60} required autoFocus /></Field><Field label="관리 코드"><input name="code" defaultValue={row.code} maxLength={80} /></Field>
    <Field label="사용 시작일" hint={add ? '기존 기간과 겹치면 기존 종료일이 새 시작일 전날로 바뀝니다.' : undefined}><DateInput label="사용 시작일" value={start} min={add ? shiftDay(original, 1) : '1000-01-01'} max="9999-12-31" required onChange={setStart} /></Field>
    <Field label="사용 종료일" hint="종료일 당일까지 명부에 표시됩니다."><DateInput label="사용 종료일" value={end} min="1000-01-01" max="9999-12-31" required onChange={setEnd} /></Field>
    <Field label="구역" hint={row.id && home !== scope ? "구역 이동 시 이전 반과 직책이 유지됩니다. 새 소속에 맞게 확인해 주세요." : undefined}><Select value={scope} options={[['', '미소속'], ...data.districts.map((item: District) => [districtKey(item), districtName(item)] as const)]} onValue={move} /></Field>
    {codeField('className', '반', codeMap(data, 'PS02'), row.className)}{codeField('title', '직책', codeMap(data, 'PS01'), row.title)}<Field label="직업구분"><Select name="job" defaultValue={job} options={jobs} /></Field></Editor>;
}
