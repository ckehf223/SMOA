import type { Row } from '../../types/common';

/** 일자별 추이 또는 시간대별 활동자·찾기 막대. 화면 폭에 맞춰 두 크기를 함께 그린다. */
export function FindingChart({ rows, title, hourly = false }: { rows: Row[]; title: string; hourly?: boolean }) {
  if (!rows.length) return <p className="muted">표시할 기록이 없습니다.</p>;
  const ceiling = Math.max(4, Math.ceil(Math.max(1, ...rows.map(row => Math.max(row.total, hourly ? row.workers : 0))) / 4) * 4);
  const draw = (compact: boolean) => {
    const width = compact ? 304 : 640, left = compact ? 28 : 45, right = width - 12, top = 14, bottom = compact ? 120 : 154, step = (right - left) / rows.length, stride = Math.ceil(rows.length / (compact ? 4 : 7));
    const x = (index: number) => left + (index + .5) * step, y = (value: number) => bottom - (bottom - top) * value / ceiling, bar = step * .32;
    return <svg className={compact ? 'finding-chart-small' : 'finding-chart-wide'} viewBox={`0 0 ${width} ${bottom + 26}`} role="img" aria-label={title}>
      {[0, 1, 2, 3, 4].map(index => { const value = ceiling * index / 4; return <g key={index}><line x1={left} x2={right} y1={y(value)} y2={y(value)} className="finding-gridline" /><text x={left - 6} y={y(value) + 4} textAnchor="end">{value}</text></g>; })}
      {!hourly && <polyline points={rows.map((row, index) => `${x(index)},${y(row.total)}`).join(' ')} className="finding-trend-stroke" />}
      {rows.map((row, index) => { const label = hourly ? `${row.hour}시` : row.date as string, tip = `${label} · 찾기 ${row.total}건${hourly ? ` · 활동자 ${row.workers}명` : ''}`, tick = index % stride === 0 || index === rows.length - 1 && index % stride >= stride / 2;
        return <g key={index}>{hourly ? <><title>{tip}</title><rect x={x(index) - bar} y={y(row.workers)} width={bar} height={bottom - y(row.workers)} className="finding-worker-bar" /><rect x={x(index)} y={y(row.total)} width={bar} height={bottom - y(row.total)} className="finding-result-bar" /></>
          : rows.length <= 62 && <circle cx={x(index)} cy={y(row.total)} r={2.7} className="finding-result-bar"><title>{tip}</title></circle>}
          {tick && <text x={x(index)} y={bottom + 20} textAnchor="middle">{hourly ? label : label.slice(5).replace('-', '/')}</text>}</g>; })}</svg>;
  };
  return <figure className="finding-chart">{draw(false)}{draw(true)}{hourly && <figcaption><span className="finding-workers-key">활동자 수(명)</span><span className="finding-results-key">찾기 건수(건)</span></figcaption>}</figure>;
}
