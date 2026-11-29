import { h, table } from '../js/ui.js';

const tracked = [['CB', '찾B'], ['CA', '찾A'], ['HB', '합B']];
const count = (value) => Number(value || 0).toLocaleString('ko-KR');
const ratio = (part, base) => base > 0 ? (part * 100 / base).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '%' : '—';
const section = (title, detail, content, action) => h('section', { class: 'panel dashboard-wb-panel' },
  h('header', { class: 'panel-head' }, h('div', {}, h('h2', { text: title }), detail && h('p', { text: detail })), action), content);
const change = (value) => (value > 0 ? '+' : '') + count(value);
const measure = (label, amount, detail) => h('article', { class: 'dashboard-wb-measure' },
  h('h3', { text: label }), h('strong', { text: amount }), h('p', { text: detail }));
const short = (date) => date.slice(5).replace('-', '/');

function trendLine(values, label) {
  const plot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  plot.setAttribute('viewBox', '0 0 100 30');
  plot.setAttribute('class', 'workbench-sparkline');
  plot.setAttribute('role', 'img');
  plot.setAttribute('aria-label', label + ' 최근 6개 기간 ' + values.join(', ') + '건');
  const line = document.createElementNS(plot.namespaceURI, 'polyline');
  const maximum = Math.max(...values, 1);
  line.setAttribute('points', values.map((x, i) => (3 + i * 94 / 5) + ',' + (27 - 23 * x / maximum)).join(' '));
  plot.append(line);
  return plot;
}

export function performancePanels(data, mode, openPeriod, classLink) {
  const { history, classes, conversions } = data;
  const current = history.at(-1), previous = history.at(-2);
  const periodName = mode === 'month' ? '월별' : mode === 'week' ? '주별' : '기간별';
  const comparison = mode === 'month' ? '전월' : mode === 'week' ? '전주' : '직전 기간';
  const score = h('section', { class: 'panel workbench-scoreboard', 'aria-label': '주요 단계 실적' },
    tracked.map(([key, label]) => h('article', {}, h('h2', { text: label + ' 건수' }),
      h('div', { class: 'workbench-score-value' }, h('strong', { text: count(current.counts[key]) }, h('small', { text: '건' })),
        trendLine(history.map(row => row.counts[key]), label)),
      h('small', { class: 'dashboard-score-context', text: comparison + ' ' + count(previous.counts[key]) + '건 · ' +
        change(current.counts[key] - previous.counts[key]) + '건' }))));
  const trend = section('최근 ' + periodName + ' 추이', '기간을 선택하면 해당 기간의 현황을 엽니다.',
    table([{ label: '기간', render: row => h('button', { type: 'button', class: 'btn small ghost',
      'aria-current': row === current ? 'date' : undefined, onclick: () => openPeriod(row),
      text: mode === 'month' ? row.from.slice(0, 7) : short(row.from) + ' ~ ' + short(row.to) }) },
    ...tracked.map(([key, label]) => ({ label, render: row => count(row.counts[key]) }))], history));
  const path = section('지역 전체 단계향상률', '조회 기간에 출발 단계에 도달한 사람 중 오늘까지 다음 단계에 도달한 비율입니다.',
    h('div', { class: 'dashboard-wb-grid' }, conversions.map(row => measure(row.from + ' → ' + row.to, ratio(row.reached, row.started),
      count(row.reached) + ' / ' + count(row.started) + '명'))));
  const classTable = section('반별 단계 실적과 향상률', '반 이름을 선택하면 같은 기간의 반별 데이터를 엽니다.',
    table([{ label: '반', render: row => row.code ? classLink(row.code, row.name) || row.name : row.name },
      ...tracked.map(([code, label]) => ({ label, render: row => count(row.counts[code]) })),
      ...[['찾B', '찾A'], ['찾A', '합B']].map(([start, end]) => ({ label: start + ' → ' + end, render: row => {
        const item = row.conversions.find(item => item.from === start && item.to === end);
        return h('div', { class: 'dashboard-wb-readout' }, h('strong', { text: ratio(item.reached, item.started) }),
          h('small', { text: count(item.reached) + ' / ' + count(item.started) + '명' }));
      } }))], classes, '조회 범위에 반이 없습니다.'));
  return { score, trend, path, classTable };
}

export function activityPanels({ activity }, comparison) {
  const { current, previous, channels, members, employments } = activity;
  const recorded = current.active + current.inactive;
  const coverage = section('명부 활동기록률', '선택 기간에는 활동자 한 사람을 한 번 집계합니다.',
    h('div', { class: 'dashboard-wb-grid' },
      measure('기록률', ratio(recorded, members), '기록 ' + count(recorded) + '명 / 현재 명부 ' + count(members) + '명'),
      ...[['active', '활동 기록'], ['inactive', '비활동만 기록'], ['missing', '기록 없음']].map(([field, label]) =>
        measure(label, count(current[field]) + '명', comparison + ' ' + count(previous[field]) + '명 · ' + change(current[field] - previous[field]) + '명'))));
  const findings = channels.reduce((sum, item) => sum + item.findings, 0);
  const mix = section('분류별 참여와 찾기', '현재 명부의 참여 인원과 찾기일 기준 실적을 함께 집계합니다.',
    table([{ key: 'name', label: '분류' }, { label: '참여 인원', render: row => count(row.workers) + '명' },
      { label: '찾기 건수', render: row => count(row.findings) + '건' }, { label: '찾기 비중', render: row => ratio(row.findings, findings) }], channels,
    '이 기간에 분류별 활동과 찾기 기록이 없습니다.'));
  const rates = section('활동자율', '현재 명부 ' + count(members) + '명 기준',
    h('div', { class: 'dashboard-wb-grid' },
      measure('지역 활동자율', ratio(current.active, members), '적극적·전도비후원·소극적 ' + count(current.active) + '명'),
      ...['노방', '소셜링'].map(name => {
        const workers = channels.find(row => row.name === name)?.workers || 0;
        return measure(name + ' 활동자율', ratio(workers, members), '참여 ' + count(workers) + '명');
      }), ...['전일자', '반일자'].map(name => measure(name + ' 비율', ratio(employments[name] || 0, members), count(employments[name]) + '명'))));
  const regional = section('지역활동기록', '활동자는 해당 기간에 활동 상태 1~3을 한 번이라도 기록한 명부 인원입니다.',
    h('div', { class: 'dashboard-wb-grid' }, [
      ['활동자', current.active, previous.active],
      ['비활동자', current.inactive + current.missing, previous.inactive + previous.missing]
    ].map(([label, value, prior]) => measure(label, count(value) + '명', comparison + ' ' + count(prior) + '명 · ' + change(value - prior) + '명'))));
  return [coverage, mix, rates, regional];
}

export function goalPanels(data, link) {
  const { gaps, goals, achieved } = data;
  return [section('구역별 목표까지 남은 건수', '1건 이상 등록한 구역·단계 목표 중 달성 ' + count(achieved) + '개 · 미달 ' + count(gaps.length) + '개',
    table([{ key: 'district', label: '구역' }, { key: 'stage', label: '단계' },
      ...[['target', '목표'], ['actual', '실적'], ['remaining', '남은 건수']].map(([key, label]) => ({ label, render: row => count(row[key]) + '건' }))],
    gaps, achieved ? '이 기간에 등록한 구역별 목표를 모두 달성했습니다.' : '이 기간과 일치하는 1건 이상의 구역 목표가 없습니다.'), link),
    section('단계별 목표 달성', '시작일과 종료일이 일치하는 구역 목표와 해당 구역 실적을 비교합니다.',
      h('div', { class: 'dashboard-wb-goals' }, goals.map(row => h('article', { class: 'dashboard-stage-card' },
        h('h3', { class: 'dashboard-stage-title', text: row.stage }, h('small', { text: row.configured ? row.configured + '구역 목표' : '미설정' })),
        h('div', { class: 'dashboard-stage-values' }, h('strong', { text: count(row.configured ? row.compared : row.allActual) },
          h('small', { text: row.configured ? '목표 구역 실적' : '전체 실적' })), h('span', { text: '/' }),
        h('div', { text: row.configured ? count(row.target) : '—' }, h('small', { text: '목표' }))),
        h('small', { text: row.target == null ? '기간 목표 미설정' : !row.target ? '목표 0건' :
          ratio(row.compared, row.target) + ' · ' + (row.remaining ? count(row.remaining) + '건 남음' : '목표 달성') }),
        row.target > 0 && h('progress', { max: row.target, value: Math.min(row.compared, row.target), 'aria-label': row.stage + ' 목표 달성' })))) )];
}
