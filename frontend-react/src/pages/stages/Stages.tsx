import '@legacy-css/stage-flow.css';
import { Page } from '../../components/layout/Page';
import { ExportButton, FilterForm, PeriodFields, PeriodPresets, ReportGrid, ReportStatus, column } from '../../components/report/Report';
import { DataTable } from '../../components/ui/DataTable';
import { Badge, Button, Field, Select, type Option } from '../../components/ui/basic';
import { Icon } from '../../components/ui/Icon';
import { emptyScope, scopeProblem, scopeQuery, ScopeSelects } from '../../domain/scope';
import { useBoot, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { todayInSeoul } from '../../lib/dates';
import { queryString } from '../../lib/query';
import type { District, Row } from '../../types/common';
import type { Choice, FilterOptions } from '../../types/performance';

const base = '/api/programs/stages', number = new Intl.NumberFormat('ko-KR'), percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
const value = (n: number | null) => n === null || n === undefined ? '—' : number.format(n), rate = (n: number | null) => n === null || n === undefined ? '—' : percent.format(n);
const extra = ['search', 'basis', 'stage', 'status', 'findingPlace', 'fromStage', 'toStage'] as const;

export default function Stages() {
  const codes = useBoot<Choice[]>(base + '/data/stage-codes'), initialDistricts = useBoot<District[]>(base + '/data/options'), today = todayInSeoul();
  const filters = useFilters('stages', 'filters', { ...emptyScope, from: today, to: today, search: '', basis: 'stage', stage: '', status: '', findingPlace: '', fromStage: '', toStage: '' }), { draft, applied } = filters;
  const options = useBoot<FilterOptions>(base + '/data/filter-options' + (applied.to ? '?asOf=' + encodeURIComponent(applied.to) : ''));
  const districts = applied.to && options.districts?.every(d => d.name) ? options.districts : initialDistricts;
  const more = queryString(Object.fromEntries(extra.map(key => [key, applied[key].trim()]))), scope = scopeQuery(applied), params = scope ? scope + more.replace('?', '&') : more;
  const query = useReport<Row>(base + '/data/period' + params), { data } = query;
  const change = (patch: Partial<typeof draft>) => { if (scopeProblem({ ...draft, ...patch })) filters.set(patch); else filters.submit(patch); };
  const pick = (from: string, to: string) => { if (!filters.submit({ from, to })) query.reload(); };
  const stages: Option[] = codes.map(row => [row.value, row.label] as const);
  const text = (key: 'search' | 'findingPlace', label: string, placeholder: string) => <Field label={label}><input type={key === 'search' ? 'search' : 'text'} maxLength={120} placeholder={placeholder} value={draft[key]} onChange={event => filters.set({ [key]: event.target.value })} onBlur={() => change({})} /></Field>;
  return <Page bodyClass="report-view" actions={<ExportButton label="현황 엑셀" url={data ? base + '/export/period.xlsx' + params : null} filename="단계 이동 분석.xlsx" disabled={query.fetching || query.stale} />}><div className="stage-flow stack report-view">
    <FilterForm filters={filters} query={query} className="panel stage-flow-form" label="단계 이동 분석 조회 조건">
      <div className="stage-flow-primary">{text('search', '통합 검색', '대상자·인도자·장소 검색')}
        <Field label="기간 기준"><Select value={draft.basis} options={[['stage', '단계별 상신일'], ['registered', '찾기 등록일'], ['transition', '일보 단계 변경일']]} onValue={basis => change({ basis })} /></Field>
        <fieldset className="report-period"><legend>조회 기간</legend><PeriodFields from={draft.from} to={draft.to} onChange={change} max={today} dash /></fieldset>
        <ScopeSelects only="classification" scope={draft} onChange={change} options={options} districts={districts} />
        <Button look="primary" icon="search" type="submit" disabled={query.fetching}>조회</Button></div>
      <details className="stage-flow-more"><summary><Icon name="filter" />상세 조건</summary><div className="stage-flow-fields"><ScopeSelects scope={draft} onChange={change} options={options} districts={districts} member="인도자" only="others" />
        <Field label="현재 단계"><Select value={draft.stage} options={[['', '전체 단계'], ['NEW', '접수 대기'], ...stages.filter(option => option[0] !== 'NEW')]} onValue={stage => change({ stage })} /></Field>
        <Field label="진행 상태"><Select value={draft.status} options={[['', '전체 상태'], ['active', '진행'], ['dropped', '탈락']]} onValue={status => change({ status })} /></Field>{text('findingPlace', '찾기 장소', '장소 일부 입력')}
        <Field label="이동 전 단계"><Select value={draft.fromStage} options={[['', '전체 출발 단계'], ...stages]} onValue={fromStage => change({ fromStage })} /></Field>
        <Field label="이동 후 단계"><Select value={draft.toStage} options={[['', '전체 도착 단계'], ...stages]} onValue={toStage => change({ toStage })} /></Field></div><p className="muted">이동 전·후 단계는 일보에서 기록한 단계 변경 이력으로 조회합니다.</p></details>
      <div className="record-period-bar"><PeriodPresets daysFirst from={draft.from} to={draft.to} onPick={pick} all options={{ weekStart: options.weekStart, today, maxDate: today }} /><Button look="small ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>조건 초기화</Button></div></FilterForm>
    <ReportStatus query={query} loading="단계별 기록을 조회하는 중입니다." />
    {data && <div className="stack" aria-busy={query.fetching}><section className="panel stage-result" aria-label="기간별 단계 현황"><header><h3>기간별 단계 현황</h3><p className="muted">{data.from || '전체 시작'} ~ {data.to}</p></header>
      <ReportGrid<Row> title="기간별 단계 현황" rows={data.inventory} rowKey={row => row.stage} columns={[column('stage', '단계', row => <Badge kind={`workflow-stage stage-tone-${data.inventory.indexOf(row) % 5}`}>{row.stage}</Badge>, { value: row => data.inventory.indexOf(row) }), column('target', '기간 목표', row => value(row.target)), column('entered', '신규 진입', row => value(row.entered)),
        column('achievement', '달성률', row => rate(row.achievement)), column('retained', '유지 보유', row => data.from ? value(row.retained) : '시작일 필요'), column('stock', '기간 말 보유', row => value(row.stock))]} />
      <p className="muted">기간 말 보유는 종료일의 마지막 확인 단계입니다. 유지 보유는 시작일 전에 그 단계에 도달했고 종료일까지 실제 탈락이 기록되지 않은 인원입니다.</p>{!!data.undated && <p className="muted">단계 일자를 확인할 수 없는 대상자 {value(data.undated)}명은 보유 계산에서 제외했습니다.</p>}</section>
    <section className="panel stage-result" aria-label="단계별 향상률"><header><h3>단계별 향상률</h3><p className="muted">선택 기간에 출발 단계에 도달한 인원 중 {data.observedThrough}까지 다음 단계에 도달한 비율입니다.</p></header>
      <DataTable<Row> id="stages.progression" label="단계별 향상률" rows={data.progression} rowKey={row => row.from + row.to} columns={[column('path', '출발 → 도착 단계', row => row.from + ' → ' + row.to), column('started', '출발 인원', row => value(row.started)), column('reached', '향상 인원', row => value(row.reached)), column('rate', '향상률', row => <strong>{rate(row.rate)}</strong>)]} /></section></div>}
  </div></Page>;
}
