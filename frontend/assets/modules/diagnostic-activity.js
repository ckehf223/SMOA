import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { preserveScrollPosition, preserveScrollDuring } from '../js/scroll-position.js';
import { reportCards, reportGrid, reportNumber } from './report-view.js';

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
const formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const format = (value) => Number.isFinite(value) ? formatter.format(value) : '산출 불가';
const hours = (minutes) => `${format(minutes / 60)} 인시간`;
const count = (value, unit = '건') => `${reportNumber(value)}${unit}`;
const placeLabel = (value) => value || '장소 미입력';
const hourLabel = (hour) => hour == null ? '시각 미입력' : `${String(hour).padStart(2, '0')}시`;
const placeValue = (place) => JSON.stringify(place || '');
const hourValue = (hour) => String(hour ?? 'unknown');
const col = (key, label) => ({ key, label });

export function diagnosticActivity(unfiltered, selection, loadWeekday, districts, onPending, viewState, onControls) {
  const panel = h('section', { class: 'panel diagnostic-activity' }, h('h3', { text: '장소·시간대별 노방 활동' }));
  if (!unfiltered) {
    panel.append(notice('info', '활동 연결 진단을 불러오지 못했습니다. 다시 조회해 주세요.'));
    return panel;
  }

  const placeOptions = [...new Set(unfiltered.cells.map((cell) => cell.place || ''))];
  const timeOptions = [...new Set(unfiltered.cells.map((cell) => cell.hour))].sort((a, b) => (a ?? 24) - (b ?? 24));
  const place = select([['', '전체 장소'], ...placeOptions.map((value) => [placeValue(value), placeLabel(value)])], selection.place);
  const hour = select([['', '전체 시간대'], ...timeOptions.map((value) => [hourValue(value), hourLabel(value)])], selection.hour);
  if (place.selectedIndex < 0) place.value = '';
  if (hour.selectedIndex < 0) hour.value = '';
  selection.place = place.value;
  selection.hour = hour.value;
  const weekday = select([['', '전체 요일'], ...weekdays.map((day, index) => [String(index), `${day}요일`])], selection.weekday);
  const district = select([['', '전체 구역'], ...districts.map(d => [JSON.stringify([d.regionCode, d.districtCode]), d.name])], selection.district);
  if (district.selectedIndex < 0) district.value = '';
  selection.district = district.value;
  const controls = { place, hour, weekday, district };
  const remembered = viewState?.bind('diagnostics.location', controls);
  Object.assign(selection, Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value])));
  onControls?.(controls, remembered);
  const results = h('div', { class: 'diagnostic-activity-results' });
  const status = h('div');
  let activity = unfiltered;
  let appliedWeekday = '';
  let appliedDistrict = '';
  let generation = 0;

  function render() {
    const cells = activity.cells.filter((cell) => (!place.value || placeValue(cell.place) === place.value)
      && (!hour.value || hourValue(cell.hour) === hour.value));
    const totals = place.value || hour.value
      ? cells.reduce((sum, cell) => ({ findings: sum.findings + cell.findings, matched: sum.matched + cell.matched,
        unmatched: sum.unmatched + cell.unmatched, minutes: sum.minutes + cell.minutes }),
      { findings: 0, matched: 0, unmatched: 0, minutes: 0 }) : activity.totals;
    clear(results).append(reportCards([
      ['전체 찾기', count(totals.findings)], ['활동 연결', count(totals.matched)],
      ['미연결', count(totals.unmatched)], ['순활동시간', hours(totals.minutes)],
    ], '장소·시간대별 노방 활동 요약'), activityMatrix(cells, activity.details), activityQuality(activity));
  }

  for (const control of [place, hour]) control.addEventListener('change', () => {
    selection.place = place.value;
    selection.hour = hour.value;
    preserveScrollDuring(panel, render);
  });

  function applyWeekday() { return preserveScrollPosition(panel, loadWeekdayData); }
  async function loadWeekdayData() {
    const value = weekday.value;
    const target = district.value;
    const request = ++generation;
    results.setAttribute('aria-busy', 'true');
    onPending(true);
    clear(status).append(notice('info', '선택한 요일의 활동 연결을 조회하는 중입니다.'));
    try {
      const next = value || target ? await loadWeekday(value, target) : unfiltered;
      if (request !== generation || !panel.isConnected) return;
      if (!next) throw new Error('선택한 요일의 연결 진단을 불러오지 못했습니다.');
      activity = next;
      appliedWeekday = value;
      appliedDistrict = target;
      selection.weekday = value;
      selection.district = target;
      clear(status);
      render();
    } catch (error) {
      if (request !== generation || !panel.isConnected) return;
      weekday.value = appliedWeekday;
      selection.weekday = appliedWeekday;
      selection.district = district.value = appliedDistrict;
      clear(status).append(notice('error', errorMessage(error)));
    } finally {
      remembered?.capture();
      if (request === generation && panel.isConnected) {
        results.removeAttribute('aria-busy');
        onPending(false);
      }
    }
  }
  weekday.addEventListener('change', () => { void applyWeekday(); });
  district.addEventListener('change', () => { void applyWeekday(); });
  panel.append(h('p', { class: 'muted', text: '인도자의 구역·반·장소가 같고 활동 구간 안에 발생한 찾기를 연결합니다. 겹친 활동시간은 사람별로 한 번만 셉니다.' }),
    h('div', { class: 'detail-local-filters diagnostic-activity-filters' }, districts.length ? field('장소·시간대 구역', district) : null,
      field('요일', weekday), field('시간대', hour), field('장소', place)), status, results);
  render();
  if (weekday.value || district.value) void applyWeekday();
  return panel;
}

function activityMatrix(cells, rows) {
  if (!cells.length) return h('p', { class: 'diagnostic-empty', text: '조회 조건에 해당하는 노방 활동·찾기 기록이 없습니다.' });

  const byPlace = new Map();
  let peak = 0;
  for (const cell of cells) {
    if (!byPlace.has(cell.place)) byPlace.set(cell.place, new Map());
    byPlace.get(cell.place).set(cell.hour, cell);
    peak = Math.max(peak, cell.perHour ?? 0);
  }
  const timeColumns = [...new Set(cells.map((cell) => cell.hour))].sort((a, b) => (a ?? 24) - (b ?? 24));
  const detail = h('section', { id: 'diagnostic-cell-detail', class: 'diagnostic-cell-detail', 'aria-labelledby': 'diagnostic-cell-title', hidden: true });
  let selectedButton = null;
  const close = () => {
    detail.hidden = true;
    selectedButton.setAttribute('aria-pressed', 'false');
    selectedButton.focus();
    selectedButton = null;
  };

  function matrixCell(label, hour, cell) {
    if (!cell) return h('td', { class: 'diagnostic-no-record', text: '기록 없음' });
    const measurable = Number.isFinite(cell.perHour);
    const rate = measurable ? `${format(cell.perHour)}건/인시간` : '산출 불가';
    const basis = measurable ? `${count(cell.matched)} / ${hours(cell.minutes)}` : `찾기 ${count(cell.findings)} · 인시간 미확인`;
    const level = measurable && peak > 0 ? Math.ceil(3 * cell.perHour / peak) : 0;
    const control = h('button', { type: 'button', class: 'diagnostic-matrix-cell', 'data-level': level, 'aria-pressed': 'false',
      'aria-controls': detail.id, 'aria-label': `${label} ${hourLabel(hour)}, ${rate}, ${basis}, 상세 보기`, onclick: () => {
        if (selectedButton === control) { close(); return; }
        selectedButton?.setAttribute('aria-pressed', 'false');
        selectedButton = control;
        control.setAttribute('aria-pressed', 'true');
        const matching = rows.filter((row) => row.place === cell.place && row.hour === cell.hour);
        const heading = h('h4', { id: 'diagnostic-cell-title', tabindex: -1, text: `${label} · ${hourLabel(hour)}` });
        const dismiss = h('button', { type: 'button', class: 'btn', text: '상세 닫기', onclick: close });
        clear(detail).append(h('header', {}, heading, dismiss), activityCellDetail(cell, matching));
        detail.hidden = false;
        heading.focus();
      } }, h('strong', { text: rate }), h('small', { text: basis }));
    return h('td', {}, control);
  }

  const grid = h('table', { class: 'data diagnostic-matrix' }, h('thead', {}, h('tr', {},
    h('th', { scope: 'col', text: '장소' }), timeColumns.map((hour) => h('th', { scope: 'col', text: hourLabel(hour) })))),
  h('tbody', {}, [...byPlace.entries()].map(([place, times]) => {
    const label = placeLabel(place);
    return h('tr', {}, h('th', { scope: 'row', text: label }), timeColumns.map((hour) => matrixCell(label, hour, times.get(hour))));
  })));
  return h('div', { class: 'diagnostic-matrix-area' },
    h('p', { class: 'muted diagnostic-matrix-note', text: '칸을 선택하면 날짜·구역·반·회차별 근거를 확인할 수 있습니다.' }),
    h('div', { class: 'table-wrap diagnostic-matrix-scroll', role: 'region', 'aria-label': '장소·시간대별 연결된 찾기', tabindex: 0 }, grid), detail);
}

function activityCellDetail(cell, rows) {
  const reached = Number.isFinite(cell.perTenHours7) ? `${format(cell.perTenHours7)}명` : '산출 불가';
  return h('div', {}, reportCards([
    ['활동 회차', count(cell.sessions, '회')], ['고유 활동자', count(cell.workers, '명')],
    ['전체 찾기', count(cell.findings), `연결 ${count(cell.matched)} · 미연결 ${count(cell.unmatched)}`],
    ['10인시간당 7일 내 만픽', reached, `${count(cell.reached7, '명')} / 관찰 완료 ${hours(cell.matureMinutes)}`],
  ], '선택한 장소·시간대 요약'), reportGrid('날짜·회차별 연결 내역', [col('date', '날짜'),
    { label: '구역', render: (row) => row.district || '구역 미입력' },
    { label: '반', render: (row) => row.className || '반 미입력' },
    { label: '회차', render: (row) => row.session || '회차 미입력' },
    col('workers', '활동자'), { label: '순활동시간', render: (row) => hours(row.minutes) },
    col('findings', '전체 찾기'), col('matched', '연결'), col('unmatched', '미연결'),
    { label: '찾기/인시간', render: (row) => format(row.perHour) },
  ], rows, '선택한 칸에 해당하는 상세 내역이 없습니다.'));
}

function activityQuality({ quality, totals }) {
  const rows = [['찾기 장소 미입력', quality.missingPlace], ['찾은 시각 미입력', quality.missingTime],
    ['활동 미연결 찾기', totals.unmatched], ['활동 시각 미입력', quality.unknownActivityTime],
    ['활동 장소 미입력', quality.unknownActivityPlace], ['활동자 미확인', quality.unknownWorker],
    ['활동 귀속 충돌', quality.conflictMinutes, '분']];
  return h('details', { class: 'detail-fold diagnostic-quality' }, h('summary', { text: '노방 기록 누락 및 연결 상태' }),
    h('p', { class: 'muted', text: '구역·요일 기준이며, 한 기록이 여러 항목에 포함될 수 있습니다.' }),
    h('dl', {}, rows.map(([label, value, unit]) => h('div', {}, h('dt', { text: label }), h('dd', { text: count(value, unit) })))));
}
