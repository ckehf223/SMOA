import '@legacy-css/district-daily-report.css';
import '@legacy-css/district-daily-tables.css';
import './districtSort.css';
import { useMemo, useState, type ReactNode } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { Page } from '../../components/layout/Page';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { Icon } from '../../components/ui/Icon';
import { useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { shiftDay, todayInSeoul } from '../../lib/dates';
import { compareGridValues } from '../../lib/grid';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';

type Measure = readonly [string, string];
interface Definition { title: string; key: string; period: string; week?: string; groups: (readonly [string, string, readonly Measure[]])[] }
const target: Measure = ['target', '목표'], actual: Measure = ['actual', '결과'], rate: Measure = ['rate', '달성률'], stage: Measure[] = [target, ['daily', '일일 결과'], ['cumulative', '누적 결과'], rate];
const performance: Definition['groups'] = [['findB', '찾B', [actual]], ['findA', '찾A', [target, actual, rate]], ['yukTta', '육따(합A)', [target, actual, rate]], ['youngTta', '영따', [target, actual]], ['gospelNew', '복음방 신규', [target, actual]], ['gospelHolding', '복음방 보유', [target, actual]]];
const definitions: Definition[] = [
  { title: '일일 신규 데이터', key: 'day', period: 'day', groups: performance }, { title: '개강 현황', key: 'week', period: 'week', week: '토~금', groups: performance }, { title: '전도 현황 통계', key: 'month', period: 'month', week: '토~금', groups: performance },
  { title: '찾B·만픽', key: 'findBManpik', period: 'findBWeek', week: '토~금', groups: [['findB', '찾B', stage], ['manpik', '만픽', stage]] }, { title: '찾A·합B', key: 'findAHapB', period: 'findAWeek', week: '토~금', groups: [['findA', '찾A', stage], ['hapB', '합B', stage]] },
  { title: '일일·주간 찾B', key: 'findBSummary', period: 'findBWeek', week: '토~금', groups: [['daily', '일일 찾B', [actual]], ['weekly', '주간 찾B', [actual]]] },
];
const whole = new Intl.NumberFormat('ko-KR'), rates = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const metric = (value: unknown, kind = '') => typeof value !== 'number' || !Number.isFinite(value) ? '—' : kind === 'rate' ? rates.format(value) + '%' : whole.format(value);

/** 구역별 일보. 기준일의 일일·주간·월간 실적을 보고용 그림과 표로 보여준다. */
export default function DistrictReport() {
  const url = useTabSearch(), today = todayInSeoul(), blank = { date: today, regionCode: '', districtCode: '' };
  const routed = useMemo(() => Object.fromEntries(['date', 'regionCode', 'districtCode'].flatMap(key => url.get(key) ? [[key, url.get(key)!]] : [])), [url]);
  const filters = useFilters('districtDailyReport', 'district-report', blank, Object.keys(routed).length ? { ...blank, ...routed } : null, blank), { draft, applied, set } = filters, query = useReport<Row>('/api/programs/districtDailyReport/data/report' + queryString(applied));
  const [tables, setTables] = useViewState('districtDailyReport', 'district-report.tables', false);
  const data = useMemo(() => { if (!query.data) return null; const summary = (row: Row): Row => ({ ...row, findBSummary: { daily: { actual: row.day?.findB?.actual }, weekly: { actual: row.findBManpik?.findB?.cumulative } } }); return { ...query.data, rows: query.data.rows.map(summary), total: query.data.total ? summary(query.data.total) : null } as Row; }, [query.data]);
  const districts: Row[] = data?.districts ?? [], regions = [...new Map(districts.map(row => [row.regionCode as string, (row.regionName || row.regionCode) as string]))], choices = districts.filter(row => row.regionCode === draft.regionCode).map(row => [row.districtCode as string, row.name as string] as const), busy = query.fetching;
  const submit = (patch?: Partial<typeof blank>) => { if (!filters.submit(patch)) query.reload(); };
  const label = data && [data.date, districts.find(row => row.regionCode === applied.regionCode)?.regionName || '권한 내 모든 지역', districts.find(row => row.regionCode === applied.regionCode && row.districtCode === applied.districtCode)?.name].filter(Boolean).join(' · ');
  function jump(key: string) { const section = document.getElementById('district-report-' + key); section?.scrollIntoView({ block: 'start' }); section?.querySelector('h3')?.focus({ preventScroll: true }); }
  return <Page bodyClass="district-daily-report"><form className="panel district-report-filters" aria-label="구역별 조회 조건" onSubmit={event => { event.preventDefault(); if (!busy) submit(); }}><Field label="기준일" className="district-report-date"><DateInput required label="기준일" value={draft.date} onChange={date => set({ date })} /></Field>
      <Field label="지역"><Select value={draft.regionCode} onValue={regionCode => set({ regionCode, districtCode: '' })} options={[['', '권한 내 모든 지역'], ...regions]} /></Field><Field label="구역"><Select disabled={!draft.regionCode || !choices.length} value={draft.districtCode} onValue={districtCode => set({ districtCode })} options={[['', '전체 구역'], ...choices]} /></Field>
      <div className="district-report-filter-actions"><Button look="ghost" disabled={busy} onClick={() => submit(blank)}>조건 초기화</Button><Button look="ghost" disabled={busy} onClick={() => submit({ date: shiftDay(today, -1) })}>어제</Button><Button look="ghost" disabled={busy} onClick={() => submit({ date: today })}>오늘</Button><button type="submit" className="btn primary" disabled={busy}><Icon name="search" />조회</button></div></form>
    <div role="status">{query.error && !busy ? <LoadError error={query.error} retry={query.reload} previous={!!data} /> : busy && <Notice>구역별 보고를 조회하는 중입니다.</Notice>}</div>
    <div aria-busy={busy}>{data && (!data.rows.length ? <section className="panel"><h3>조회할 구역이 없습니다</h3><p className="muted">지역과 구역 조건을 확인하고 다시 조회하세요.</p></section> : <>
      <section className="panel district-report-overview"><div className="district-report-overview-head"><div className="district-report-section-title"><h3>일일 결과</h3><p>{label}</p></div><Select className="district-report-jump" aria-label="보고 바로가기" value="" onValue={jump} options={[['', '보고 바로가기'], ...definitions.map(({ key, title }) => [key, title] as const)]} /></div>
        <dl className="district-report-kpis">{[['findB', '찾B'], ['findA', '찾A'], ['hapB', '합B']].map(([key, name]) => <div key={key} data-metric={key}><dt>{name}</dt><dd>{metric(data.total?.day?.[key]?.actual)}</dd></div>)}</dl></section>
      <div className="district-report-images">{definitions.map(definition => <ReportFigure key={definition.key} {...{ data, definition }} />)}</div>
      <details className="panel district-tables-disclosure" open={tables} onToggle={event => { if (event.target === event.currentTarget) setTables(event.currentTarget.open); }}><summary><span>표로 보기</span><Icon name="chevron" /></summary><div className="district-tables-grid">{definitions.map(definition => <DistrictTable key={definition.key} {...{ data, definition }} />)}</div></details></>)}</div></Page>;
}

function DistrictTable({ data, definition: { title, key, groups, period, week } }: { data: Row; definition: Definition }) {
  const [sort, setSort] = useState<{ column: string; direction: number } | null>(null);
  const staged = groups.some(([, , measures]) => measures.some(([name]) => name === 'cumulative')), regions = new Set(data.rows.map((row: Row) => row.regionCode)).size > 1, { from, to } = data.periods[period], main = staged ? 'cumulative' : 'actual', id = `district-table-${key}-details`;
  const line = (row: Row, total = false) => <tr key={total ? 'total' : row.regionCode + '|' + row.districtCode}><th scope="row" className="district-table-district">{row.districtName || (total ? '합계' : row.districtCode)}{!total && regions && row.regionName && <small>{row.regionName}</small>}</th>{groups.map(([group, , measures]) => { const value = row[key]?.[group], amount = metric(value?.[main]), rest = measures.filter(([name]) => name !== main);
    return <td key={group}><strong className={amount === '—' ? 'muted' : ''}>{amount}</strong>{rest.length > 0 && <span className="district-table-measures">{rest.map(([name, label]) => <span key={name}><span className={name === 'rate' ? 'district-table-rate-label' : undefined}>{label} </span><span className="district-table-detail-value">{metric(value?.[name], name)}</span></span>)}</span>}</td>; })}</tr>;
  const rows: Row[] = data.rows;
  const value = (row: Row, column: string) => column === 'district' ? row.districtName || row.districtCode : row[key]?.[column]?.[main] ?? null;
  const ordered = sort ? [...rows].sort((a, b) => compareGridValues(value(a, sort.column), value(b, sort.column), sort.direction)) : rows;
  function heading(column: string, label: string) {
    const direction = sort?.column === column ? sort.direction : 0;
    return <th key={column} scope="col" className={column === 'district' ? 'district-table-district' : undefined}
      aria-sort={direction === 1 ? 'ascending' : direction === -1 ? 'descending' : undefined}>
      <button type="button" className="district-sort" aria-label={label + ' 정렬'}
        onClick={() => setSort(direction === -1 ? null : { column, direction: direction === 1 ? -1 : 1 })}>{label}</button>
    </th>;
  }
  return <section id={'district-table-' + key} className="panel district-table-sheet"><header><h3 tabIndex={-1}>{title}</h3><p className="muted">{[from === to ? from : `${from} ~ ${to}`, week].filter(Boolean).join(' · ')}</p></header>{staged && <p id={id} className="district-table-note">큰 숫자는 주간 누적 결과입니다.</p>}
    <div className="table-wrap district-table-scroll" role="region" tabIndex={0} aria-label={title}><table className="data" aria-label={title} aria-describedby={staged || key === 'day' ? id : undefined}><thead><tr>{heading('district', '구역')}{groups.map(([group, label]) => heading(group, label))}</tr></thead><tbody>{ordered.map(row => line(row))}</tbody>{data.total && <tfoot>{line(data.total, true)}</tfoot>}</table></div>
    {key === 'day' && <p id={id} className="district-table-note district-table-attribution">영따는 일일 실적을 교사 구역, 주간 실적을 인도자 구역으로 집계합니다.</p>}</section>;
}

const colors = { ink: '#15291a', grid: '#d8ddda', green: '#a9d08e', pale: '#e2efda', white: '#ffffff', gray: '#f2f3f2', yellow: '#fff09b', rate: '#fff2a4' }, shortDate = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`;
function ReportFigure({ data, definition }: { data: Row; definition: Definition }) {
  const [open, setOpen] = useState(false), { key, title } = definition, image = useMemo(() => <ReportImage {...{ data, definition }} />, [data, definition]);
  return <figure className="district-report-image-card" id={'district-report-' + key} data-report={key}><figcaption><h3 tabIndex={-1}>{title}</h3><span className="muted">확대</span></figcaption><button type="button" className="district-report-image-button" aria-label={title + ' 이미지 확대'} onClick={() => setOpen(true)}>{image}</button>
    {open && <Dialog className="district-report-image-dialog" label={title + ' 확대'} onClose={() => setOpen(false)}><header><h3>{title}</h3><Button look="small" data-autofocus="" onClick={() => setOpen(false)}>닫기</Button></header><div className="district-report-image-scroll" tabIndex={0} role="region" aria-label={title}>{image}</div></Dialog>}</figure>;
}
/** 단톡방에 올리던 보고 양식 그대로의 그림. */
function ReportImage({ data, definition: { key, title, groups, period, week } }: { data: Row; definition: Definition }) {
  const paired = key === 'findBManpik' || key === 'findAHapB', rows: Row[] = data.rows, regions = new Set(rows.map(row => row.regionCode)).size > 1, first = regions ? 116 : 82, columns = groups.flatMap(([group, label, measures]) => measures.map(([kind, caption]) => ({ group, label, kind, caption }))), wide = key === 'findBSummary' ? 232 : paired ? 58 : 46, width = first + wide * columns.length, high = 22, top = 90, footer = top + (rows.length + 1) * high, height = footer + 25;
  const { from, to } = data.periods[period], range = from === to ? shortDate(from) : shortDate(from) + ' ~ ' + shortDate(to), names = [...new Set(rows.map(row => row.regionName).filter(Boolean))], region = names.length === 1 ? names[0] : '전체 지역', month = Number(data.date.slice(5, 7)), captions: Record<string, string> = { day: shortDate(data.date) + ' 신규데이터', week: month + '월 개강 현황', month: month + '월 전도 현황 통계' }, caption = captions[key] ? `${region} ${captions[key]}` : title;
  const shapes: ReactNode[] = [], notes: string[] = [];
  function cell(x: number, y: number, w: number, h: number, text: string, fill = colors.white, bold = false, color = colors.ink) {
    const fit = text.length * 7.2 > w - 6 ? { textLength: w - 8, lengthAdjust: 'spacingAndGlyphs' } : {};
    shapes.push(<rect key={shapes.length} x={x} y={y} width={w} height={h} fill={fill} stroke={colors.grid} strokeWidth={0.7} />, <text key={shapes.length + 1} x={x + w / 2} y={y + h / 2 + 4} fill={color} textAnchor="middle" fontSize={12} fontWeight={bold ? 700 : 400} {...fit}>{text}</text>);
  }
  cell(0, 0, width, 34, caption, paired ? colors.yellow : colors.white, true); cell(0, 34, first, 56, region, colors.white, true);
  let offset = first;
  groups.forEach(([, label, measures], index) => { cell(offset, 34, measures.length * wide, 32, label, index % 2 ? colors.green : colors.pale, true); measures.forEach(([, text], at) => cell(offset + at * wide, 66, wide, 24, text, colors.white, true)); offset += measures.length * wide; });
  const line = (item: Row, index: number, total = false) => {
    const y = top + index * high, name = total ? '총합' : [regions && item.regionName, item.districtName || item.districtCode].filter(Boolean).join(' ');
    cell(0, y, first, high, name, total ? colors.green : colors.gray, true);
    notes.push(name + ' ' + columns.map(({ group, label, kind, caption: head }, at) => { const value = item[key]?.[group]?.[kind], text = metric(value, kind), hot = paired && kind === 'rate'; cell(first + at * wide, y, wide, high, text, total ? colors.green : hot ? colors.rate : colors.white, total, hot && Number.isFinite(value) ? '#b93c25' : colors.ink); return `${label} ${head} ${text}`; }).join(', '));
  };
  rows.forEach((item, index) => line(item, index)); if (data.total) line(data.total, rows.length, true);
  cell(0, footer, width, 25, (week ? `주간 기준 ${week} · ` : '') + range, paired ? colors.green : colors.pale, true);
  return <svg className="district-report-image" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={`${caption} · ${range} · ${notes.join(' / ')}`} fontFamily={'"Malgun Gothic", "Noto Sans CJK KR", system-ui, sans-serif'} data-report-image={key}><title>{caption}</title>{shapes}</svg>;
}
