import { useEffect, useRef, useState } from 'react';
import { MenuLink } from '../../lib/menuRouter';
import { reportNumber as number, shortDate } from '../../lib/format';
import { Notice } from '../ui/basic';

export interface DayPoint { day: string; total: number }
const axis = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
const amount = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? number(value) + '건' : '—';

function Chart({ days, previous, compact, index, href }: { days: DayPoint[]; previous: DayPoint[]; compact: boolean; index: number; href: (day: string) => string | null }) {
  const viewport = useRef<HTMLDivElement>(null);
  const slots = Math.max(days.length, previous.length), left = compact ? 39 : 48, base = compact ? 320 : 640;
  const digits = Math.max(2, ...[...days, ...previous].filter(point => Number.isFinite(point.total)).map(point => number(point.total).length));
  const width = Math.max(base, left + 26 + Math.max(0, slots - 1) * Math.max(26, digits * 7 + 8)), right = width - 26, top = 20, bottom = 145;
  const highest = Math.max(0, ...[...days, ...previous].map(point => Number.isFinite(point.total) ? point.total : 0));
  const scale = Math.max(4, Math.ceil(highest / 4) * 4);
  const x = (at: number) => slots > 1 ? left + (right - left) * at / (slots - 1) : (left + right) / 2;
  const y = (value: number) => bottom - (bottom - top) * value / scale;
  const labels = Math.min(days.length, compact ? 4 : 7);
  useEffect(() => {
    const box = viewport.current!;
    if (box.scrollWidth <= box.clientWidth) return;
    const at = x(index) * box.scrollWidth / width;
    if (at < box.scrollLeft + 24 || at > box.scrollLeft + box.clientWidth - 24) box.scrollLeft = at - box.clientWidth / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  const series = (points: DayPoint[], prior: boolean) => {
    const segments: { x: number; y: number; point: DayPoint; index: number }[][] = [[]];
    points.forEach((point, at) => {
      if (Number.isFinite(point.total)) segments.at(-1)!.push({ x: x(at), y: y(point.total), point, index: at });
      else if (segments.at(-1)!.length) segments.push([]);
    });
    return segments.filter(segment => segment.length).map((segment, key) => {
      const line = segment.map(point => `${point.x},${point.y}`).join(' ');
      return <g key={key}>
        {!prior && segment.length > 1 && <polygon className="dashboard-trend-area" points={`${segment[0].x},${bottom} ${line} ${segment.at(-1)!.x},${bottom}`} />}
        <polyline className={prior ? 'dashboard-prior-line' : 'dashboard-trend-line'} points={line} />
        {segment.map(({ x: px, y: py, point, index: at }) => {
          const other = (prior ? days : previous)[at], close = other && Number.isFinite(other.total) && Math.abs(py - y(other.total)) < 26;
          const below = close && (prior ? point.total <= other.total : point.total < other.total), half = number(point.total).length * 3.5 + 4;
          const mark = <><circle className={prior ? 'dashboard-prior-point' : 'dashboard-trend-point'} cx={px} cy={py} r={3.5} />
            <text className={`dashboard-point-value${prior ? ' dashboard-prior-value' : ''}`} x={Math.min(width - half, Math.max(half, px))} y={below ? py + 16 : py - 10} textAnchor="middle">{number(point.total)}</text></>;
          const link = prior ? null : href(point.day), label = `${point.day} 찾기 ${number(point.total)}건 · 구역별 데이터`;
          return link ? <MenuLink key={at} to={link} aria-label={label} className="dashboard-chart-link"><title>{label}</title><circle className="dashboard-trend-hit" cx={px} cy={py} r={12} />{mark}</MenuLink> : <g key={at}>{mark}</g>;
        })}</g>;
    });
  };
  return <div ref={viewport} className={`dashboard-trend-viewport ${compact ? 'dashboard-trend-compact' : 'dashboard-trend-wide'}`} {...(width > base ? { role: 'region', tabIndex: 0, 'aria-label': '일별 찾기 그래프' } : {})}>
    <svg className="dashboard-trend" viewBox={`0 0 ${width} 192`} role="group" style={width > base ? { minWidth: width } : undefined}
      aria-label={previous.length ? '선택한 기간과 이전 기간의 일별 찾기 건수, 단위 건' : '선택한 기간의 일별 찾기 건수, 단위 건'}>
      {[0, 1, 2, 3, 4].map(step => { const value = scale * step / 4; return <g key={step}><line className="dashboard-grid" x1={left} y1={y(value)} x2={right} y2={y(value)} />
        <text x={left - 8} y={y(value) + 4} textAnchor="end">{axis.format(value)}</text></g>; })}
      {Array.from({ length: labels }, (_, tick) => { const at = labels === 1 ? 0 : Math.round((days.length - 1) * tick / (labels - 1));
        return <text key={tick} x={x(at)} y={bottom + 35} textAnchor="middle">{shortDate(days[at].day)}</text>; })}
      <line className="dashboard-trend-guide" x1={x(index)} x2={x(index)} y1={top} y2={bottom} aria-hidden="true" />
      {series(days, false)}{series(previous, true)}
    </svg></div>;
}

export function DailyTrend({ days, previous, comparison, href, linkText }: {
  days: DayPoint[]; previous: DayPoint[]; comparison: { from: string; to: string; label: string } | null; href: (day: string) => string | null; linkText: string;
}) {
  const last = Math.max(days.length, previous.length) - 1;
  const [picked, setPicked] = useState<number | null>(null);
  if (!days.some(point => Number.isFinite(point.total))) return <Notice>선택한 기간에 집계된 날짜가 없습니다.</Notice>;
  const index = Math.min(picked ?? days.length - 1, last), current = days[index] as DayPoint | undefined, prior = previous[index] as DayPoint | undefined;
  const link = current && href(current.day);
  return <div>
    <div className="dashboard-series-key"><span className="dashboard-series">조회 기간</span>
      {previous.length > 0 && comparison && <span className="dashboard-series dashboard-series-prior">{comparison.label} {shortDate(comparison.from)}~{shortDate(comparison.to)}</span>}</div>
    {[false, true].map(compact => <Chart key={String(compact)} {...{ days, previous, compact, index, href }} />)}
    <div className="dashboard-trend-inspector">
      {last > 0 && <input type="range" min={0} max={last} value={index} aria-label="일별 찾기 건수 확인 날짜" aria-valuetext={current ? `${shortDate(current.day)} ${amount(current.total)}` : undefined}
        onChange={event => setPicked(Number(event.target.value))} />}
      <output className="dashboard-date-readout" aria-live="off"><span>{current ? `${shortDate(current.day)} · ${amount(current.total)}` : '조회 기간 · —'}</span>
        {previous.length > 0 && <span>{prior ? `${shortDate(prior.day)} · ${amount(prior.total)}` : `${comparison?.label || '이전 기간'} · —`}</span>}</output>
      <span className="dashboard-wb-drill">{link && <MenuLink className="dashboard-analysis-link" to={link}>{linkText}</MenuLink>}</span></div>
  </div>;
}
