import { useEffect, useRef, useState } from 'react';
import { ReportCards, ReportGrid, ReportStatus, column } from '../../components/report/Report';
import { Button, Field, Notice, Select } from '../../components/ui/basic';
import { districtChoices } from '../../domain/scope';
import type { ReportQuery } from '../../hooks/useData';
import { districtKey, splitDistrict } from '../../lib/districts';
import { reportNumber } from '../../lib/format';
import type { Values } from '../../lib/query';
import type { District, Row } from '../../types/common';

export type Place = { place: string; hour: string; weekday: string; district: string };
const formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }), ok = (value: unknown): value is number => Number.isFinite(value);
const format = (value: unknown) => ok(value) ? formatter.format(value) : '산출 불가', hours = (minutes: number) => `${format(minutes / 60)} 인시간`, count = (value: number, unit = '건') => `${reportNumber(value)}${unit}`;
const placeLabel = (value: string | null) => value || '장소 미입력', hourLabel = (hour: number | null) => hour === null || hour === undefined ? '시각 미입력' : `${String(hour).padStart(2, '0')}시`;
const placeValue = (place: string | null) => JSON.stringify(place || ''), hourValue = (hour: number | null) => String(hour ?? 'unknown'), byHour = (a: number | null, b: number | null) => (a ?? 24) - (b ?? 24);

export function venueParams(place: Place, scoped: boolean, exporting = false): Values {
  const { regionCode, districtCode } = splitDistrict(scoped ? '' : place.district) as Record<string, string | undefined>;
  return { weekday: place.weekday, ...(regionCode ? exporting ? { venueRegionCode: regionCode, venueDistrictCode: districtCode } : { regionCode, districtCode } : {}) } as Values;
}

/** 새 기간의 선택지에 없는 조건은 화면과 엑셀 양쪽에서 제외한다. */
export function venueSelection(data: Row | null, selected: Place, districts: District[]): Place {
  const cells: Row[] = data?.cells ?? [];
  return {
    place: cells.some(cell => placeValue(cell.place) === selected.place) ? selected.place : '',
    hour: cells.some(cell => hourValue(cell.hour) === selected.hour) ? selected.hour : '',
    district: districts.some(row => districtKey(row) === selected.district) ? selected.district : '',
    weekday: selected.weekday,
  };
}

export function Activity({ data, query, place, setPlace, districts }: { data: Row | null; query: ReportQuery<Row>; place: Place; setPlace: (place: Place) => void; districts: District[] }) {
  const local = !!place.weekday || !!(districts.length && place.district);
  const { place: chosen, hour } = place;
  if (!data) return <section className="panel diagnostic-activity"><h3>장소·시간대별 노방 활동</h3><Notice>활동 연결 진단을 불러오지 못했습니다. 다시 조회해 주세요.</Notice></section>;
  const activity = local && query.data ? query.data : data, places = [...new Set<string>(data.cells.map((cell: Row) => cell.place || ''))], times = [...new Set<number | null>(data.cells.map((cell: Row) => cell.hour))].sort(byHour);

  const cells = (activity.cells as Row[]).filter(cell => (!chosen || placeValue(cell.place) === chosen) && (!hour || hourValue(cell.hour) === hour));
  const totals = chosen || hour ? cells.reduce<Row>((sum, cell) => ({ findings: sum.findings + cell.findings, matched: sum.matched + cell.matched, unmatched: sum.unmatched + cell.unmatched, minutes: sum.minutes + cell.minutes }), { findings: 0, matched: 0, unmatched: 0, minutes: 0 }) : activity.totals;
  const set = (patch: Partial<Place>) => setPlace({ ...place, ...patch });
  return <section className="panel diagnostic-activity"><h3>장소·시간대별 노방 활동</h3><p className="muted">인도자의 구역·반·장소가 같고 활동 구간 안에 발생한 찾기를 연결합니다. 겹친 활동시간은 사람별로 한 번만 셉니다.</p>
    <div className="detail-local-filters diagnostic-activity-filters">{districts.length > 0 && <Field label="장소·시간대 구역"><Select value={place.district} options={[['', '전체 구역'], ...districtChoices(districts)]} onValue={district => set({ district })} /></Field>}
      <Field label="요일"><Select value={place.weekday} options={[['', '전체 요일'], ...[...'일월화수목금토'].map((day, index) => [String(index), day + '요일'] as const)]} onValue={weekday => set({ weekday })} /></Field>
      <Field label="시간대"><Select value={hour} options={[['', '전체 시간대'], ...times.map(value => [hourValue(value), hourLabel(value)] as const)]} onValue={value => set({ hour: value })} /></Field>
      <Field label="장소"><Select value={chosen} options={[['', '전체 장소'], ...places.map(value => [placeValue(value), placeLabel(value)] as const)]} onValue={value => set({ place: value })} /></Field></div>
    {local && <ReportStatus query={query} loading="선택한 요일의 활동 연결을 조회하는 중입니다." />}
    {local && !query.data ? null : <div className="diagnostic-activity-results" aria-busy={local && query.fetching}><ReportCards label="장소·시간대별 노방 활동 요약" values={[['전체 찾기', count(totals.findings)], ['활동 연결', count(totals.matched)], ['미연결', count(totals.unmatched)], ['순활동시간', hours(totals.minutes)]]} />
      <Matrix cells={cells} rows={activity.details} /><Quality activity={activity} /></div>}</section>;
}

function Matrix({ cells, rows }: { cells: Row[]; rows: Row[] }) {
  const [selected, setSelected] = useState(''), opener = useRef<HTMLButtonElement | null>(null), heading = useRef<HTMLHeadingElement>(null);
  const id = (cell: Row) => placeValue(cell.place) + hourValue(cell.hour), current = cells.find(cell => id(cell) === selected);
  useEffect(() => { if (selected) heading.current?.focus(); }, [selected]);
  if (!cells.length) return <p className="diagnostic-empty">조회 조건에 해당하는 노방 활동·찾기 기록이 없습니다.</p>;
  const peak = Math.max(0, ...cells.map(cell => cell.perHour ?? 0)), places = [...new Set<string | null>(cells.map(cell => cell.place))], times = [...new Set<number | null>(cells.map(cell => cell.hour))].sort(byHour);
  const close = () => { setSelected(''); opener.current?.focus(); };
  return <div className="diagnostic-matrix-area"><p className="muted diagnostic-matrix-note">칸을 선택하면 날짜·구역·반·회차별 근거를 확인할 수 있습니다.</p>
    <div className="table-wrap diagnostic-matrix-scroll" role="region" aria-label="장소·시간대별 연결된 찾기" tabIndex={0}><table className="data diagnostic-matrix"><thead><tr><th scope="col">장소</th>{times.map(hour => <th key={hourValue(hour)} scope="col">{hourLabel(hour)}</th>)}</tr></thead>
      <tbody>{places.map(place => <tr key={placeValue(place)}><th scope="row">{placeLabel(place)}</th>{times.map(hour => { const cell = cells.find(item => item.place === place && item.hour === hour);
        if (!cell) return <td key={hourValue(hour)} className="diagnostic-no-record">기록 없음</td>;
        const measured = ok(cell.perHour), rate = measured ? `${format(cell.perHour)}건/인시간` : '산출 불가', basis = measured ? `${count(cell.matched)} / ${hours(cell.minutes)}` : `찾기 ${count(cell.findings)} · 인시간 미확인`;
        return <td key={hourValue(hour)}><button type="button" className="diagnostic-matrix-cell" data-level={measured && peak > 0 ? Math.ceil(3 * cell.perHour / peak) : 0} aria-pressed={id(cell) === selected} aria-controls="diagnostic-cell-detail" aria-label={`${placeLabel(place)} ${hourLabel(hour)}, ${rate}, ${basis}, 상세 보기`}
          onClick={event => { if (id(cell) === selected) close(); else { opener.current = event.currentTarget; setSelected(id(cell)); } }}><strong>{rate}</strong><small>{basis}</small></button></td>; })}</tr>)}</tbody></table></div>
    {current && <section id="diagnostic-cell-detail" className="diagnostic-cell-detail" aria-labelledby="diagnostic-cell-title"><header><h4 id="diagnostic-cell-title" tabIndex={-1} ref={heading}>{placeLabel(current.place)} · {hourLabel(current.hour)}</h4><Button onClick={close}>상세 닫기</Button></header>
      <CellDetail cell={current} rows={rows.filter(row => row.place === current.place && row.hour === current.hour)} /></section>}</div>;
}
function CellDetail({ cell, rows }: { cell: Row; rows: Row[] }) {
  return <div><ReportCards label="선택한 장소·시간대 요약" values={[['활동 회차', count(cell.sessions, '회')], ['고유 활동자', count(cell.workers, '명')], ['전체 찾기', count(cell.findings), `연결 ${count(cell.matched)} · 미연결 ${count(cell.unmatched)}`],
    ['10인시간당 7일 내 만픽', ok(cell.perTenHours7) ? `${format(cell.perTenHours7)}명` : '산출 불가', `${count(cell.reached7, '명')} / 관찰 완료 ${hours(cell.matureMinutes)}`]]} />
    <ReportGrid<Row> title="날짜·회차별 연결 내역" rows={rows} empty="선택한 칸에 해당하는 상세 내역이 없습니다." columns={[column('date', '날짜'), column('district', '구역', row => row.district || '구역 미입력'), column('className', '반', row => row.className || '반 미입력'), column('session', '회차', row => row.session || '회차 미입력'), column('workers', '활동자'),
      column('minutes', '순활동시간', row => hours(row.minutes), { value: row => row.minutes }), column('findings', '전체 찾기'), column('matched', '연결'), column('unmatched', '미연결'), column('perHour', '찾기/인시간', row => format(row.perHour))]} /></div>;
}
function Quality({ activity: { quality, totals } }: { activity: Row }) {
  const rows: [string, number, string?][] = [['찾기 장소 미입력', quality.missingPlace], ['찾은 시각 미입력', quality.missingTime], ['활동 미연결 찾기', totals.unmatched], ['활동 시각 미입력', quality.unknownActivityTime], ['활동 장소 미입력', quality.unknownActivityPlace], ['활동자 미확인', quality.unknownWorker], ['활동 귀속 충돌', quality.conflictMinutes, '분']];
  return <details className="detail-fold diagnostic-quality"><summary>노방 기록 누락 및 연결 상태</summary><p className="muted">구역·요일 기준이며, 한 기록이 여러 항목에 포함될 수 있습니다.</p><dl>{rows.map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd>{count(value, unit)}</dd></div>)}</dl></details>;
}
