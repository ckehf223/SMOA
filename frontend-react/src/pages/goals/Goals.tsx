import '@legacy-css/activity-goals.css';
import { useState } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { api } from '../../api/client';
import { ActionButton } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { ExportButton, FilterForm, PeriodFields, PeriodPresets, ReportStatus, column, type Column } from '../../components/report/Report';
import { Badge, Button, Field, Select } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { currentWeek } from '../../domain/scope';
import { useCalendar, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useProgram } from '../../hooks/useSession';
import { districtKey, districtName as optionName, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { District, Row } from '../../types/common';
import { GoalEditor, goalsBase, periodKey, periodRows } from './GoalEditor';

const units: Record<string, string> = { week: '주간', month: '월간', custom: '직접 지정' }, number = (value: unknown) => value === null || value === undefined ? '—' : Number(value).toLocaleString('ko-KR');
const place = (row: Row) => [row.regionName, row.districtName].filter(Boolean).join(' / ') || (row.className ? '전체 구역' : '구역 미지정'), classLabel = (row: Row) => row.classLabel || row.className;

export default function Goals() {
  const calendar = useCalendar(), { permission } = useProgram(), url = useTabSearch();
  const [routed] = useState(() => { const values: Record<string, string> = {}; for (const key of ['from', 'to', 'className', 'stage']) if (url.has(key)) values[key] = url.get(key)!; const district = districtKey({ regionCode: url.get('regionCode') ?? '', districtCode: url.get('districtCode') ?? '' }); if (district) values.district = district; return values; });
  const filters = useFilters('goals', 'filters', { ...currentWeek(calendar.weekStart), district: '', className: '', stage: '' }, routed), { draft, applied } = filters;
  const params = queryString({ from: applied.from, to: applied.to, ...splitDistrict(applied.district), className: applied.className, stage: applied.stage }), query = useReport<Row>(goalsBase + '/data/list' + params), { data } = query;
  const [editing, setEditing] = useState<{ row: Row | null; classMode: boolean } | null>(null);
  const rows = data ? periodRows(data) : [], shown = applied.stage ? rows.filter(row => row.targets[applied.stage] !== null && row.targets[applied.stage] !== undefined) : rows, canWrite = permission.write && Array.isArray(data?.periods);
  const matrix = { stages: data?.stages ?? [], canWrite, open: (row: Row | null, classMode = false) => setEditing({ row, classMode }) };
  return <Page bodyClass="activity-goal-view goals-view" actions={<ExportButton url={data ? goalsBase + '/export' + params : null} filename="goals.xlsx" disabled={query.fetching || query.stale} />}>
    <section className="panel business-filters"><FilterForm filters={filters} query={query}><fieldset className="report-period"><legend>조회 기간</legend><PeriodFields from={draft.from} to={draft.to} onChange={filters.set} /></fieldset>
      <PeriodPresets from={draft.from} to={draft.to} options={{ weekStart: calendar.weekStart }} all onPick={(from, to) => { if (!filters.submit({ from, to })) query.reload(); }} />
      <Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...(data?.districts ?? []).map((row: District) => [districtKey(row), optionName(row)] as const)]} onValue={district => filters.set({ district })} /></Field>
      <Field label="반"><Select value={draft.className} options={[['', '전체 반'], ...(data?.classes ?? []).filter((code: string) => code !== '0B').map((code: string) => [code, data!.classOptions?.[code] || code] as const)]} onValue={className => filters.set({ className })} /></Field>
      <Field label="단계"><Select name="stage" value={draft.stage} options={[['', '전체 단계'], ...(data?.stages ?? []).map((row: Row) => [row.code, row.name] as const)]} onValue={stage => filters.set({ stage })} /></Field>
      <Button look="primary" type="submit" disabled={query.fetching}>조회</Button><Button look="ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>초기화</Button></FilterForm></section>
    <ReportStatus query={query} />{data && <section className="panel business-results" aria-busy={query.fetching} inert={query.fetching || query.stale}><Matrix {...matrix} rows={shown.filter(row => !row.className)} /><Matrix {...matrix} rows={shown.filter(row => row.className)} classMode />
      {data.items.length > 0 && <Details items={data.items} canWrite={canWrite} reload={query.reload} open={item => { const row = rows.find(period => periodKey(period) === periodKey(item)); if (row) matrix.open(row); }} />}</section>}
    {editing && data && <GoalEditor data={data} initial={applied} original={editing.row} classMode={editing.classMode} weekStart={calendar.weekStart} onClose={() => setEditing(null)} onSaved={query.reload} />}</Page>;
}

function Matrix({ stages, rows, canWrite, open, classMode = false }: { stages: Row[]; rows: Row[]; canWrite: boolean; open: (row: Row | null, classMode?: boolean) => void; classMode?: boolean }) {
  const title = classMode ? '반별 기간 목표' : '구역별 기간 목표';
  const columns: Column<Row>[] = [column('districtName', '구역 · 반', row => <div className="activity-member"><strong>{place(row)}</strong>{row.className && <small className="muted">{classLabel(row)}</small>}</div>),
    column('period', '기간', row => <div className="goal-period-cell"><span>{row.from} — {row.to}</span><small className="muted">{units[row.periodUnit] || row.periodUnit}</small></div>, { value: row => row.from }),
    ...stages.map(({ code, name }) => column<Row>(code, name, row => { const target = row.targets[code]; if (target === null || target === undefined) return <span className="muted" aria-label="목표 미설정">—</span>;
      return <div className="goal-matrix-values"><strong aria-label={`목표 ${number(target)}건`}>{number(target)}건</strong>{row.actuals?.[code] !== null && row.actuals?.[code] !== undefined && <small className="muted">실적 {number(row.actuals[code])}건</small>}</div>; }, { value: row => row.targets[code] ?? null })),
    ...(canWrite ? [column<Row>('actions', '관리', row => <Button look="small" aria-label={[place(row), classLabel(row), row.from, row.to, '기간 목표 편집'].filter(Boolean).join(' ')} onClick={() => open(row)}>편집</Button>, { sort: false })] : [])];
  return <section className="goal-matrix"><header className="goal-matrix-head"><div><h3>{title}</h3><p className="muted">주별·월별·직접 지정한 기간의 목표와 실적을 비교합니다.</p></div>{canWrite && <Button look="primary" icon="plus" onClick={() => open(null, classMode)}>{classMode ? '반 목표 입력' : '구역 목표 입력'}</Button>}</header>
    <DataTable<Row> id={classMode ? 'goals.class' : 'goals.district'} label={title} className="goal-results-grid" columns={columns} rows={rows} rowKey={periodKey} empty="조회 조건에 등록된 목표가 없습니다." /></section>;
}
function Details({ items, canWrite, reload, open }: { items: Row[]; canWrite: boolean; reload: () => void; open: (item: Row) => void }) {
  return <details className="goal-achievement-details"><summary>단계별 실적 상세</summary><DataTable<Row> id="goals.items" label="기간별 목표와 실적" title={`기간별 목표와 실적 (${number(items.length)}건)`} className="goal-results-grid" rows={items} rowKey={(row, index) => row.id ?? index}
    columns={[column('districtName', '구역', place), column('className', '반', classLabel), column('periodUnit', '기간 구분', row => units[row.periodUnit] || row.periodUnit), column('from', '시작일'), column('to', '종료일'), column('stageName', '단계', row => row.stageName || row.stageId), column('target', '목표', row => number(row.target)), column('actual', '실적', row => number(row.actual)), column('shortfall', '미달', row => number(row.shortfall)),
      column('rate', '달성률', row => row.rate === null || row.rate === undefined ? '—' : <Badge kind={Number(row.rate) >= 100 ? 'ok' : 'warn'}>{Number(row.rate).toFixed(1)}%</Badge>),
      ...(canWrite ? [column<Row>('actions', '관리', row => <div className="actions"><Button onClick={() => open(row)}>편집</Button><ActionButton confirm="이 자료를 해제하시겠습니까?" success="해제되었습니다." onDone={reload} run={() => api.write('DELETE', `${goalsBase}/data/items/${encodeURIComponent(row.id)}?version=${encodeURIComponent(row.version)}`)}>해제</ActionButton></div>, { sort: false })] : [])]} /></details>;
}
