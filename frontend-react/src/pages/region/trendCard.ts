/** 주간 그래프 계산과 JPG 저장. 화면(SVG)과 저장 이미지(캔버스)가 같은 도형 목록을 쓴다. */
export interface Week { from: string; to: string; partial?: boolean }
export interface Measure { count?: number; rate?: number; stock?: number; stockSource?: string }
export type MetricKey = 'count' | 'rate' | 'stock';
export interface PlotPoint { week: Week; value: number | undefined; snapshot: boolean; x: number }
export interface Plot { points: PlotPoint[]; metric: MetricKey; ceiling: number; step: number; trend: [number, number][] | null }
export type Theme = Record<'text' | 'muted' | 'grid' | 'bar' | 'latest' | 'trend' | 'paper', string>;
export type Shape = { kind: 'line' | 'rect' | 'text'; attrs: Record<string, string | number>; text?: string; title?: string; value?: number | 'missing' };

export const WIDTH = 388, HEIGHT = 205;
const LEFT = 36, RIGHT = 376, TOP = 23, BOTTOM = 169;
export const FONT = '"Malgun Gothic", "Noto Sans CJK KR", system-ui, sans-serif';
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
const BOOK: Theme = { text: '#162c43', muted: '#425c73', grid: '#d4dde6', bar: '#7097bc', latest: '#255981', trend: '#936039', paper: '#ffffff' };
export const SCREEN: Theme = { text: 'var(--text)', muted: 'var(--muted)', grid: 'var(--line)', bar: 'var(--trend-card-bar)', latest: 'var(--trend-first)', trend: 'var(--trend-second)', paper: 'var(--panel)' };
const shortDate = (date: string) => date.slice(5).replace('-', '/');
const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);

/** 진행 중인 주를 뺀 완료 주의 최소제곱 추세선. */
function trendLine(points: PlotPoint[], ceiling: number): [number, number][] | null {
  const samples = points.flatMap(point => !point.week.partial && finite(point.value) ? [{ x: point.x, y: point.value }] : []);
  if (samples.length < 2) return null;
  const mean = (key: 'x' | 'y') => samples.reduce((sum, point) => sum + point[key], 0) / samples.length, meanX = mean('x'), meanY = mean('y');
  const slope = samples.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / samples.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  const at = (x: number) => meanY + slope * (x - meanX);
  let start = samples[0].x, end = samples.at(-1)!.x;
  if (slope !== 0) {
    const lower = meanX - meanY / slope, upper = meanX + (ceiling - meanY) / slope;
    start = Math.max(start, Math.min(lower, upper));
    end = Math.min(end, Math.max(lower, upper));
  }
  return start < end ? [[start, at(start)], [end, at(end)]] : null;
}

export function buildPlot(weeks: Week[], measures: (Measure | undefined)[], metric: MetricKey, ceiling: number): Plot {
  const step = (RIGHT - LEFT) / weeks.length;
  const points = weeks.map((week, index) => ({ week, value: measures[index]?.[metric], snapshot: metric === 'stock' && measures[index]?.stockSource === 'snapshot', x: LEFT + step * (index + .5) }));
  return { points, metric, ceiling, step, trend: trendLine(points, ceiling) };
}
const text = (value: number | undefined, metric: MetricKey) => finite(value) ? number.format(value) + (metric === 'rate' ? '%' : '') : '—';
const spoken = (value: number | undefined, metric: MetricKey) => text(value, metric) + (finite(value) && metric !== 'rate' ? '건' : '');
export const plotSummary = ({ points, metric }: Plot) => points.map(point => `${shortDate(point.week.from)} ${spoken(point.value, metric)}${point.week.partial ? ' 진행 중' : ''}`).join(', ');

export function plotShapes({ points, metric, ceiling, step, trend }: Plot, theme: Theme): Shape[] {
  const y = (value: number) => BOTTOM - (BOTTOM - TOP) * value / ceiling, shapes: Shape[] = [], labels: Shape[] = [];
  for (let index = 0; index < 5; index++) {
    const value = ceiling * index / 4;
    shapes.push({ kind: 'line', attrs: { x1: LEFT, y1: y(value), x2: RIGHT, y2: y(value), stroke: theme.grid, strokeDasharray: index ? '2 4' : 'none' } },
      { kind: 'text', attrs: { x: LEFT - 5, y: y(value) + 3.5, fill: theme.muted, textAnchor: 'end', fontSize: 10.5 }, text: compact.format(value) + (metric === 'rate' ? '%' : '') });
  }
  points.forEach(({ week, value, x, snapshot }, index) => {
    const valid = finite(value), recent = index === points.length - 1, top = valid ? Math.min(BOTTOM - 1.5, y(value)) : BOTTOM, accent = recent ? theme.latest : theme.bar, width = step * .51;
    shapes.push({ kind: 'rect', attrs: { x: x - step / 2, y: TOP - 12, width: step, height: BOTTOM - TOP + 35, fill: 'transparent' }, value: valid ? value : 'missing',
      title: `${week.from} ~ ${week.to} · ${spoken(value, metric)}${week.partial ? ' · 진행 중' : ''}${snapshot ? ' · 스냅샷' : ''}` });
    if (valid) shapes.push({ kind: 'rect', attrs: { x: x - width / 2, y: top, width, height: BOTTOM - top, rx: 2, fill: accent, fillOpacity: week.partial ? .35 : 1,
      stroke: week.partial ? accent : 'none', strokeDasharray: week.partial ? '3 2' : 'none', pointerEvents: 'none' } });
    const displayed = text(value, metric) + (snapshot ? '*' : '');
    labels.push({ kind: 'text', attrs: { x, y: top - 5, textAnchor: 'middle', fill: valid ? theme.text : theme.muted, fontSize: 14, fontWeight: recent ? 800 : 600,
      ...(displayed.length > 5 ? { textLength: step - 5, lengthAdjust: 'spacingAndGlyphs' } : {}) }, text: displayed },
    { kind: 'text', attrs: { x, y: BOTTOM + 15, textAnchor: 'middle', fill: recent ? theme.text : theme.muted, fontSize: 12, fontWeight: recent ? 700 : 500 }, text: shortDate(week.from) });
    if (week.partial) labels.push({ kind: 'text', attrs: { x, y: BOTTOM + 28, textAnchor: 'middle', fill: theme.muted, fontSize: 9 }, text: '진행 중' });
  });
  if (trend) shapes.push({ kind: 'line', attrs: { className: 'region-trend-regression', x1: trend[0][0], x2: trend[1][0], y1: y(trend[0][1]), y2: y(trend[1][1]), stroke: theme.trend, strokeWidth: 2.2, strokeDasharray: '5 4', strokeLinecap: 'round', pointerEvents: 'none' } });
  return [...shapes, ...labels];
}

function paint(ctx: CanvasRenderingContext2D, plot: Plot, width: number) {
  ctx.save();
  ctx.scale(width / WIDTH, width / WIDTH);
  for (const { kind, attrs, text: label } of plotShapes(plot, BOOK)) {
    const px = (name: string) => Number(attrs[name] ?? 0), stroke = attrs.stroke as string | undefined;
    ctx.globalAlpha = 1;
    ctx.setLineDash(String(attrs.strokeDasharray ?? '').split(' ').map(Number).filter(Boolean));
    ctx.lineWidth = px('strokeWidth') || 1;
    ctx.lineCap = (attrs.strokeLinecap as CanvasLineCap) || 'butt';
    if (kind === 'text') {
      ctx.font = `${attrs.fontWeight || 400} ${px('fontSize')}px ${FONT}`;
      ctx.textAlign = attrs.textAnchor === 'end' ? 'right' : 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = attrs.fill as string;
      ctx.fillText(label!, px('x'), px('y'), px('textLength') || WIDTH);
      continue;
    }
    ctx.beginPath();
    if (kind === 'rect') {
      if (px('rx')) ctx.roundRect(px('x'), px('y'), px('width'), px('height'), px('rx')); else ctx.rect(px('x'), px('y'), px('width'), px('height'));
      if (attrs.fill !== 'transparent') { ctx.fillStyle = attrs.fill as string; ctx.globalAlpha = Number(attrs.fillOpacity ?? 1); ctx.fill(); ctx.globalAlpha = 1; }
    } else { ctx.moveTo(px('x1'), px('y1')); ctx.lineTo(px('x2'), px('y2')); }
    if (stroke && stroke !== 'none') { ctx.strokeStyle = stroke; ctx.stroke(); }
  }
  ctx.restore();
}

export async function saveJpeg(plot: Plot, title: string, metricTitle: string, range: string) {
  const width = 620, height = 417, canvas = document.createElement('canvas');
  canvas.width = width * 2; canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서 JPG를 만들 수 없습니다.');
  ctx.scale(2, 2);
  ctx.fillStyle = BOOK.paper; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = BOOK.latest; ctx.fillRect(0, 0, width, 5);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = BOOK.text; ctx.font = '700 27px ' + FONT; ctx.fillText(title, 26, 39, width - 52);
  ctx.fillStyle = BOOK.muted; ctx.font = '500 15px ' + FONT; ctx.fillText(metricTitle + ' · ' + range, 26, 71, width - 52);
  ctx.save(); ctx.translate(18, 88); paint(ctx, plot, width - 36); ctx.restore();
  ctx.font = '500 12px ' + FONT;
  ctx.fillText('SMOA · 구역별 8주 추이' + (plot.trend ? '   – – 완료 주 추세' : '') + (plot.points.some(point => point.snapshot) ? '   * 기준일 스냅샷' : ''), 26, 397, width - 52);
  const file = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .94));
  if (!file || file.type !== 'image/jpeg') throw new Error('JPG 파일을 저장하지 못했습니다.');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = [title, metricTitle, range].join('_').replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim().slice(0, 160) + '.jpg';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
