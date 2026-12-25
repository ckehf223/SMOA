import type { Column } from '../ui/DataTable';
import { reportNumber } from '../../lib/format';
import type { PerformanceData } from '../../types/performance';
import { ReportTable } from './Report';

type Cohort = Pick<PerformanceData, 'metrics' | 'rows' | 'transitions' | 'total'>;
type CohortRow = { district: string; group: string; values: Record<string, number> };
export function CohortTable({ data, label }: { data: Cohort; label: string }) {
  const names = new Map(data.metrics.map(metric => [metric.key, metric.label]));
  const total: CohortRow = { district: '조회 합계', group: '조회 합계', values: data.total };
  const columns: Column<CohortRow>[] = [{ key: 'group', label, render: row => label === '구역' ? row.district : row.group },
    ...data.transitions.map(({ from, to, advanced }): Column<CohortRow> => ({
      key: from + '-' + to, label: `${names.get(from)} → ${names.get(to)}`, value: ({ values }) => values[from] ? values[advanced] / values[from] : null,
      render: ({ values }) => {
        const base = values[from], reached = values[advanced];
        return base ? <span className="report-heat-value" data-level={Math.ceil(reached / base * 4)}><strong>{(100 * reached / base).toFixed(1)}%</strong>
          <small>{reportNumber(reached)} / {reportNumber(base)}건</small></span> : '—';
      } }))];
  return <ReportTable title={label === '구역' ? '단계향상률 지도' : '단계향상률'} columns={columns} rows={data.rows.length ? [...data.rows, total] : []} pinnedRow={row => row === total}
    description="조회 기간에 출발 단계에 도달한 대상자를 기준으로 같은 날과 기간 종료 뒤의 향상까지 집계합니다." />;
}
