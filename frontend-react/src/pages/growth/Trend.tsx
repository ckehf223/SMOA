import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DataTable, type Column } from '../../components/ui/DataTable';
import { Notice, Select } from '../../components/ui/basic';
import { coaching, difference, findingAnalysis, formatUnit as format, insightsFor, median, metricsFor, offsets, profiles, valueOf, weeklyEvidence,
  type Coaching, type Evidence, type Locations, type MetricDef, type Observation, type Program, type SiteRow, type Window } from '../../domain/growth';
import type { Row } from '../../types/common';

export interface TrendUi { index: number; dimension: string; metric?: string; compare?: string }
type Series = (Row | null | undefined)[];
const ticks = ['기준', '1주', '2주', '1개월', '2개월', '3개월'], order = [5, 4, 3, 2, 1, 0];
const compact = (n: number | null, unit?: string) => n === null ? '—' : unit === '분' && n >= 60 ? Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0') : String(n);
const width = (n: number | null, max: number) => Math.max(0, Math.min(100, (n || 0) * 100 / max));
const dates = (win: Window) => win.from + ' ~ ' + win.to.slice(win.from.slice(0, 4) === win.to.slice(0, 4) ? 5 : 0);
const known = (values: (number | null)[]) => values.filter((value): value is number => value !== null && Number.isFinite(value));
const mix = (tone: string, amount: number): CSSProperties => ({ backgroundColor: `color-mix(in srgb,var(${tone}) ${amount}%,var(--panel))` });
function Difference({ now, prior, unit, strong = true }: { now: number | null; prior: number | null; unit: string; strong?: boolean }) {
  const { text, delta } = difference(now, prior, unit), tone = !delta ? 'steady' : delta > 0 ? 'up' : 'down';
  return strong ? <strong data-growth={tone}>{text}</strong> : <span data-growth={tone}>{text}</span>;
}
const tileLabels: Record<string, string> = { participation: '참여율 (%)', proactiveDays: '적극 활동', leaders: '사후 주관 인원', reporters: '사후보고 인원', repeat: '2일 이상 참여' };
const groupLabel = (row: Row, program: Program): string => program === 'regionData' ? row.district : program === 'memberData' ? row.group + ' · ' + row.district : row.group;

export function Trend({ data, program, ui, setUi, openGroup }: {
  data: { current: Window; previous: Window; history: Window[]; metrics: { key: string; label: string }[] }; program: Program; ui: TrendUi; setUi: (ui: TrendUi) => void; openGroup: (id: string) => boolean;
}) {
  const profile = profiles[program], windows = [data.current, data.previous, ...data.history], groups = new Map<string, string>();
  const values = windows.map(win => new Map(win.rows.map(row => { if (!groups.has(row.selection)) groups.set(row.selection, groupLabel(row, program)); return [row.selection as string, row.values as Row] as const; })));
  const [picked, setPicked] = useState<string | null>(null);
  const header = useRef<HTMLDivElement>(null), action = useRef<HTMLElement>(null);
  if (!groups.size) return <Notice>여섯 기간에 확인할 업무 기록이 없습니다. 기준일이나 대상을 바꿔 보세요.</Notice>;
  const selection = groups.size === 1 ? [...groups.keys()][0] : picked, { index } = ui, individual = program === 'memberData' && selection !== null;
  const choose = (next: number) => setUi({ ...ui, index: next });
  const reveal = (node: HTMLElement | null) => { node?.focus({ preventScroll: true }); node?.scrollIntoView({ block: 'start' }); };
  const series: Series = windows.map((win, i) => selection !== null ? values[i].get(selection) : win.rows.length ? win.total : null);
  const sets = metricsFor(program, data.metrics, individual), all = sets.flatMap(set => set.entries);
  const lead = profile.lead.map(key => all.find(item => item.key === key)).filter((item): item is MetricDef => !!item).map(item => ({ ...item, label: tileLabels[item.key] ?? item.label }));
  const locations = findingAnalysis(windows, selection, index, program), evidence = weeklyEvidence(windows, selection, index);
  const plan = coaching(series, index, program, individual, evidence, locations), { good, check } = insightsFor(series, index, program, individual);
  const highlight = (at: number) => at === index ? 'trend-highlight' : undefined;

  return <div className="growth-report trend-report">
    <div ref={header} className="growth-card trend-top" tabIndex={-1}><div className="growth-heading"><h3>{profile.title}</h3><strong>{selection === null ? '전체 ' + profile.unit : groups.get(selection)}</strong>
      {selection !== null && groups.size > 1 && <button type="button" className="btn small" onClick={() => setPicked(null)}>비교 목록</button>}</div>
      <div className="growth-period" role="group" aria-label="비교 시점">{offsets.slice(1).map((text, i) => <button key={text} type="button" aria-pressed={index === i + 1} onClick={() => choose(i + 1)}>{text}</button>)}</div>
      <p className="muted"><span>기준 {dates(windows[0])}</span><span>{offsets[index]} {dates(windows[index])}</span></p></div>
    <div className="growth-report">
      <Overview {...{ series, lead, all, ui, setUi, choose }} />
      <button type="button" className="gt-first" onClick={() => reveal(action.current)}><span>먼저 해 볼 일</span><strong>{plan.plans[0].title}</strong><span>실행안 보기 ↓</span></button>
      <Rhythm {...{ evidence, program, index, individual }} now={series[0]} />
      <Readout plan={plan} changes={[...good, ...locations.good, ...check, ...locations.check]} index={index} action={action} />
      <Places {...{ locations, program, selection, ui, setUi, highlight }} />
      {groups.size > 1 && selection === null && <Compare {...{ groups, values, profile, lead, ui, setUi }} options={metricsFor(program, data.metrics, program === 'memberData').flatMap(set => set.entries)}
        open={id => { if (!openGroup(id)) { setPicked(id); reveal(header.current); } }} />}
      <div className="growth-card trend-history"><h3>여섯 기간 비교</h3><p className="muted">표를 옆으로 밀면 이전 기간까지 볼 수 있습니다.</p>
        <p className="muted">—는 기록 또는 분모가 없는 경우입니다. 0은 해당 범위에 기록된 건수가 0인 경우입니다.</p>
        {sets.map(({ title, entries }) => <section key={title}><h4>{title}</h4><DataTable id={`${program}.history.${title}`} label={title} rows={entries} rowKey={row => row.key} columns={[{ key: 'label', label: '지표' },
          ...windows.map((_, i): Column<MetricDef> => ({ key: 'w' + i, label: offsets[i], className: highlight(i), headClass: highlight(i), render: row => format(valueOf(series[i], row.key), row.unit) }))]} /></section>)}
        <details><summary>산정 기준과 비교 날짜</summary>{windows.map((win, i) => <p key={i}>{offsets[i]} · {dates(win)}</p>)}
          <p>상태가 기록된 인원 중 적극 활동·전도비 후원·소극 활동을 한 번이라도 기록한 사람을 참여로 봅니다. 참여 연인원은 한 사람의 하루를 한 번 셉니다.</p>
          <p>활동시간은 시작일 기준으로 명부가 연결된 사람마다 겹친 구간을 합칩니다. 사후보고는 주관·참여 보고서를 한 번씩 세고 개인 찾기만 합산합니다. 단계 실적과 더하지 않습니다.</p>
          <p>각 단계는 도달일 기준으로 독립 집계합니다. 기록 누락이나 입력 지연이 있으면 수치가 낮게 보일 수 있습니다.</p></details></div>
    </div></div>;
}

function Overview({ series, lead, all, ui, setUi, choose }: { series: Series; lead: MetricDef[]; all: MetricDef[]; ui: TrendUi; setUi: (ui: TrendUi) => void; choose: (index: number) => void }) {
  const { index } = ui, first = lead.find(item => series.some(row => (valueOf(row, item.key) ?? 0) > 0)) ?? lead[0], metric = all.find(item => item.key === ui.metric) ?? first;
  const nums = series.map(row => valueOf(row, metric.key)), present = known(nums), draw = (key: string) => setUi({ ...ui, metric: key });
  return <div className="gt-overview"><section className="growth-card gt-graph"><div className="growth-heading"><h3>성장 추이</h3>
    <Select aria-label="그래프 지표" value={metric.key} options={all.map(item => [item.key, item.label])} onValue={draw} /></div>
    <div className="gt-main-plot"><div className="gt-headline" aria-live="polite"><div><small>기준 7일</small><strong>{format(nums[0], metric.unit)}</strong></div>
      <div><small>{offsets[index]} {format(nums[index], metric.unit)}</small><Difference now={nums[0]} prior={nums[index]} unit={metric.unit} /></div>
      <div><small>최고 기록</small><b>{present.length ? format(Math.max(...present), metric.unit) : '—'}</b></div></div><LineChart {...{ nums, index, choose }} unit={metric.unit} /></div></section>
  <section className="growth-card gt-map"><div className="growth-heading"><h3>한눈에 보는 변화</h3><small>지표를 눌러 추이를 확인하세요.</small></div>
    <div className="gt-row gt-scale"><small>지표</small>{order.map(i => <small key={i}>{ticks[i]}</small>)}</div>
    {lead.map(item => { const row = series.map(value => valueOf(value, item.key)), max = Math.max(1, ...known(row));
      return <button key={item.key} type="button" className="gt-row trend-tile" aria-pressed={item.key === metric.key} onClick={() => draw(item.key)}><span><b>{item.label}</b><Difference now={row[0]} prior={row[index]} unit={item.unit} /></span>
        {order.map(i => <span key={i} data-sample={i === index ? 'prior' : i === 0 ? 'now' : 'other'} title={`${offsets[i]} ${format(row[i], item.unit)}`} aria-label={`${offsets[i]} ${format(row[i], item.unit)}`}
          style={mix('--growth-current', row[i] === null ? 0 : 4 + width(row[i], max) * .23)}>{compact(row[i], item.unit)}</span>)}</button>; })}
    <small>같은 행에서 색이 진할수록 값이 큽니다. —는 기록이나 분모가 없는 경우입니다.</small></section></div>;
}

function LineChart({ nums, unit, index, choose }: { nums: (number | null)[]; unit: string; index: number; choose: (index: number) => void }) {
  const max = Math.max(1, ...known(nums)), y = (n: number | null) => 81 - width(n, max) * .64, x = (i: number) => (5.5 - i) * 100 / 6;
  const earlier = known(nums.slice(1)), mid = earlier.length >= 2 ? median(earlier) : null;
  return <div><div className="gt-line" role="group" aria-label="과거부터 현재까지의 추이. 이전 시점을 눌러 비교할 수 있습니다.">
    {mid !== null && <i className="gt-median" style={{ top: `${y(mid)}%` }} />}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path vectorEffect="non-scaling-stroke"
      d={order.map(i => nums[i] === null ? '' : (nums[i + 1] == null ? 'M' : 'L') + x(i) + ' ' + y(nums[i])).join(' ')} /></svg>
    {order.map(i => { const label = `${offsets[i]} ${nums[i] === null ? '기록 없음' : format(nums[i], unit)}`;
      const body = <><span className="gt-coordinate" style={{ top: `${y(nums[i])}%` }}><b>{compact(nums[i], unit)}</b>{nums[i] !== null && <i />}</span><small>{i ? ticks[i] + ' 전' : ticks[i]}</small></>;
      return i ? <button key={i} type="button" className="gt-point" title={label} aria-label={label} aria-pressed={index === i} onClick={() => choose(i)}>{body}</button>
        : <div key={i} className="gt-point" title={label} aria-label={label} data-now="yes">{body}</div>; })}</div>
  <div className="gt-axis-note" aria-live="polite">{mid !== null ? <span className="gt-reference">이전 {earlier.length}개 기간 중앙값 {format(unit === '분' ? Math.round(mid) : Math.round(mid * 10) / 10, unit)}</span>
    : <small>중앙값은 이전 기록 2개부터 표시합니다.</small>}<small>시점별 7일 · {unit === '분' ? '1시간 미만은 분' : unit}</small></div></div>;
}

function Stacked({ label, segments }: { label: string; segments: [string, number][] }) {
  const total = segments.reduce((sum, [, value]) => sum + value, 0);
  return <section className="gt-stack"><h4>{label}</h4>{total > 0 && <div className="gt-track" aria-hidden="true">{segments.map(([text, value], i) => <i key={text} data-part={i} style={{ width: `${width(value, total)}%` }} />)}</div>}
    <div className="gt-segments">{segments.map(([text, value], i) => <span key={text} data-part={i}>{text}<b>{format(value, '명')}</b></span>)}</div></section>;
}

function Rhythm({ evidence, program, index, individual, now }: { evidence: Evidence; program: Program; index: number; individual: boolean; now: Row | null | undefined }) {
  const { days, movement: m } = evidence, cls = program === 'classData';
  const rows = [['active', individual ? '참여' : '참여자', '명'], ['minutes', '활동시간', '분'], ['reports', '사후보고', '건'], ['findings', '찾B', '건']] as const;
  return <section className="growth-card gt-rhythm"><div className="growth-heading"><h3>{individual ? '나의 요일별 활동' : cls ? '반원 참여와 역할 분담' : program === 'regionData' ? '구역 참여의 변화' : '개인별 참여 현황'}</h3>
    <small>{offsets[index]}과 기준 7일 비교</small></div>
    {!individual && (m || now?.logs) && <div className="gt-breakdown">{m && <Stacked label={`두 기간 모두 상태가 기록된 ${m.continued + m.started + m.paused + m.inactive}명`}
      segments={[['참여 유지', m.continued], ['비활동 → 참여', m.started], ['참여 → 비활동', m.paused], ['비활동 유지', m.inactive]]} />}
      {!!now?.logs && (cls ? <Stacked label="이번 반 활동의 반복 참여" segments={[['이틀 이상', now.repeat], ['하루만', now.active - now.repeat], ['비활동', now.logged - now.active]]} />
        : <Stacked label="기준 7일의 참여 구성" segments={[['적극 활동', now.proactive], ['그 외 참여', now.active - now.proactive], ['비활동', now.logged - now.active]]} />)}</div>}
    <div className="gt-week"><div className="gt-week-row gt-week-head"><small>요일</small>{days[0].map(day => <b key={day.name}>{day.name[0]}</b>)}</div>
      {rows.map(([key, title, unit]) => { const max = Math.max(1, ...known(days[0].map(day => day[key])));
        const show = (n: number | null) => individual && key === 'active' && n !== null ? (n ? '참여' : '쉼') : compact(n, unit);
        return <div key={key} className="gt-week-row"><small>{title}</small>{days[0].map((day, i) => { const n = now ? day[key] : null, p = evidence.hasPrior ? days[index][i][key] : null;
          return <div key={day.name} title={`${day.name} ${title} · ${offsets[index]} ${format(p, unit)} → ${format(n, unit)}`} style={mix('--growth-up', width(n, max) * .18)}><b>{show(n)}</b><small>{show(p)}</small></div>; })}</div>; })}</div>
    <small>윗줄은 기준 7일, 아랫줄은 {offsets[index]}입니다. 활동시간이 1시간 이상이면 시와 분으로, 1시간 미만은 분으로 표시합니다.</small></section>;
}

function Readout({ plan, changes, index, action }: { plan: Coaching; changes: string[]; index: number; action: React.RefObject<HTMLElement | null> }) {
  const observation = (item: Observation) => <article key={item.title}><b>{item.title}</b><strong>{item.proof}</strong><p>{item.meaning}</p></article>;
  const block = (title: string, items: Observation[], fallback: string, type: string) => <section className={`gt-observations ${type}`}><h4>{title}</h4>
    {items.length ? items.slice(0, 2).map(observation) : <p className="muted">{fallback}</p>}{items.length > 2 && <details><summary>{title} {items.length - 2}개 더 보기</summary>{items.slice(2).map(observation)}</details>}</section>;
  return <section className="growth-card trend-readout"><div className="growth-heading"><h3>기준 7일의 변화</h3><span className="muted">{offsets[index]} 대비</span></div>
    <div className="trend-notes">{block('잘하고 있는 점', plan.strengths, '확인할 기록이 더 필요합니다. 다음 활동과 사후보고를 남기면 같은 요일끼리 비교할 수 있습니다.', 'gt-positive')}
      {block('점검할 부분', plan.risks, '현재 기록에서 뚜렷한 감소는 보이지 않습니다. 다음 7일에도 같은 조건에서 유지되는지 확인해 보세요.', 'gt-warning')}</div>
    <section ref={action} className="gt-next" tabIndex={-1}><div className="growth-heading"><h3>다음 7일에 시도할 활동</h3><small>우선순위가 높은 순서입니다.</small></div>
      <div className="gt-steps">{plan.plans.map(({ title, task, measure }, i) => <article key={title}><h4><span>{i + 1}</span>{title}</h4><p>{task}</p><div><b>7일 뒤 확인</b><p>{measure}</p></div></article>)}</div></section>
    {changes.length > 0 && <details className="gt-facts"><summary>지표별 변화 더 보기 ({changes.length})</summary><ul>{changes.map((text, i) => <li key={i}>{text}</li>)}</ul></details>}</section>;
}

/** 같은 눈금으로 두 기간의 실제 건수를 비교한다. */
function PairedBars({ rows, index, unit, empty = null }: { rows: { label: string; counts: (number | null)[] }[]; index: number; unit: string; empty?: ReactNode }) {
  const top = (row: { counts: (number | null)[] }) => Math.max(row.counts[0] ?? 0, row.counts[index] ?? 0);
  const visible = rows.filter(row => row.counts[0] !== null || row.counts[index] !== null).sort((a, b) => top(b) - top(a)).slice(0, 5), max = Math.max(1, ...visible.map(top));
  if (!visible.length) return empty;
  return <div className="gt-bars"><div className="growth-legend"><span>{offsets[index]}</span><span className="gt-now-key">기준 7일</span><small>두 기간 중 큰 값 기준 상위 {visible.length}개</small></div>
    {visible.map(row => <div key={row.label} className="gt-bar-row"><div><b>{row.label}</b><Difference now={row.counts[0]} prior={row.counts[index]} unit={unit} /></div>
      <div>{[index, 0].map(i => <div key={i} className="gt-bar" data-current={i === 0 ? 'yes' : undefined}><span><i style={{ width: `${width(row.counts[i], max)}%` }} /></span><b>{format(row.counts[i], unit)}</b></div>)}</div></div>)}</div>;
}

function Places({ locations, program, selection, ui, setUi, highlight }: { locations: Locations; program: Program; selection: string | null; ui: TrendUi; setUi: (ui: TrendUi) => void; highlight: (i: number) => string | undefined }) {
  const { index, dimension } = ui, name = ({ place: '장소', weekday: '요일', hour: '시간대', slot: '장소 · 요일 · 시간대' } as Record<string, string>)[dimension], people = program === 'classData' && dimension === 'slot' && selection !== null;
  const rows = locations.dimensions[dimension];
  return <section className="growth-card trend-history trend-sites"><h3>{locations.title}</h3>{locations.empty ? <p className="muted">여섯 기간에 찾기 기록이 없어 장소·요일·시간대별 분포를 비교할 수 없습니다.</p> : <>
    {locations.total > 0 && <div className="trend-peaks">{['장소', '요일', '시간대'].map((label, i) => <div key={label}><small>최다 {label}</small><strong>{locations.peaks[i] || '입력 없음'}</strong></div>)}</div>}
    {locations.note.map(text => <p key={text}>{text}</p>)}
    <div className="growth-period" role="group" aria-label="찾기 분포">{([['place', '장소별'], ['weekday', '요일별'], ['hour', '시간대별'], ['slot', '조합별']] as const).map(([key, text]) =>
      <button key={key} type="button" aria-pressed={key === dimension} onClick={() => setUi({ ...ui, dimension: key })}>{text}</button>)}</div>
    <div className="trend-site-grid"><PairedBars rows={rows.filter(row => row.known)} index={index} unit="건" />
      <DataTable<SiteRow> id={`growth.sites.${dimension}`} label={`찾기 ${name} 분포`} rows={rows} rowKey={row => row.label} columns={[{ key: 'label', label: name },
        { key: 'change', label: offsets[index] + ' 대비', render: row => <Difference strong={false} now={row.counts[0]} prior={row.counts[index]} unit="건" />, value: row => (row.counts[0] ?? 0) - (row.counts[index] ?? 0) },
        ...offsets.map((label, i): Column<SiteRow> => ({ key: 'w' + i, label, className: highlight(i), headClass: highlight(i), render: row => format(row.counts[i]) + (people && row.counts[i] ? ' · ' + row.people[i] + '명' : '') }))]} />
      {people && <p className="muted">인원은 같은 장소·요일·시간대에 찾기를 기록한 인도자 중 명부에 연결된 사람을 한 번씩 셉니다.</p>}</div>
    <p className="muted">찾은 날과 1시간 단위로 집계합니다. 찾기 기록이 없는 기간은 —로 표시합니다. 장소와 시간대별 활동량이 달라 건수만으로 효율을 판단할 수 없습니다.</p></>}</section>;
}

function Compare({ groups, values, profile, lead, options, ui, setUi, open }: { groups: Map<string, string>; values: Map<string, Row>[]; profile: { unit: string }; lead: MetricDef[]; options: MetricDef[];
  ui: TrendUi; setUi: (ui: TrendUi) => void; open: (id: string) => void }) {
  const target = options.find(item => item.key === ui.compare) ?? options.find(item => item.key === lead[0].key) ?? options[0], { index } = ui;
  return <section className="growth-card trend-history"><div className="growth-heading gt-graph-head"><h3>{profile.unit}별 비교 · {offsets[index]} 대비</h3>
    <Select aria-label={`${profile.unit}별 비교 지표`} value={target.key} options={options.map(item => [item.key, item.label])} onValue={compare => setUi({ ...ui, compare })} /></div>
    <div className="gt-group-bars"><PairedBars index={index} unit={target.unit} empty={<p className="muted">이 지표로 비교할 기록이 없습니다.</p>} rows={[...groups].map(([id, name]) => ({ label: name, counts: values.map(map => valueOf(map.get(id), target.key)) }))} /></div>
    <p className="muted">이름을 선택하면 해당 {profile.unit}의 상세 분석이 열립니다.</p>
    <DataTable<[string, string]> id={`growth.compare.${profile.unit}`} label={`${profile.unit}별 변화`} rows={[...groups]} rowKey={([id]) => id} columns={[
      { key: 'group', label: profile.unit, render: ([id, name]) => <button type="button" className="report-group-link" onClick={() => open(id)}>{name}</button>, value: ([, name]) => name },
      ...lead.map(({ key, label, unit }): Column<[string, string]> => ({ key, label, value: ([id]) => valueOf(values[0].get(id), key), render: ([id]) => { const now = valueOf(values[0].get(id), key);
        return <div>{format(now, unit)}<br /><Difference strong={false} now={now} prior={valueOf(values[index].get(id), key)} unit={unit} /></div>; } }))]} /></section>;
}
