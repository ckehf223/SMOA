import { clear, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { reportNumber as number, reportTable } from './report-view.js';
import { changeFor, growthBreakdown, nextStep, pairGroups, stageReview } from './growth-model.js';

const names = { regionData: '구역', classData: '반', memberData: '개인' };
const directions = { up: '증가', steady: '유지', down: '감소', zero: '양쪽 0건' };
const signed = value => (value > 0 ? '+' : '') + number(value) + '건';
const rate = value => value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
const count = value => number(value) + '건';
const pairName = (row, group) => group === '구역' ? row.district
  : group === '개인' ? row.group + ' · ' + row.district : row.group;
const colored = (direction, text) => h('strong', { 'data-growth': direction, text });

function distribution(counts, size, unit) {
  const ring = h('div', { class: 'growth-ring', 'aria-hidden': 'true' },
    h('strong', { text: number(size) }), h('span', { text: '분석 대상' }));
  let offset = 0;
  const stops = [];
  const labels = Object.entries(counts).map(([key, value]) => {
    const end = offset + value * 100 / size;
    if (value) stops.push(`var(--growth-${key}) ${offset}% ${end}%`);
    offset = end;
    return h('li', { 'data-growth': key }, h('span', { text: directions[key] }),
      h('strong', { text: number(value) + unit }));
  });
  ring.style.backgroundImage = 'conic-gradient(' + stops.join(',') + ')';
  return h('div', { class: 'growth-distribution' }, ring, h('ul', {}, labels));
}

function overview(data, group, metric, breakdown, picker) {
  const { counts, rows, gained, lost } = breakdown;
  const total = changeFor({ current: data.current.total, previous: data.previous.total }, metric.key);
  const prior = data.period === 'week' ? '전주' : '전월';
  const leader = rows.find(row => row.change.direction === 'up');
  const lag = rows.find(row => row.change.direction === 'down');
  const unit = group === '개인' ? '명' : '개';
  const summary = total.previous === 0 && total.current > 0 ? prior + ' 0건으로 증감률을 계산하지 않습니다.'
    : total.direction === 'zero' ? '두 기간 모두 0건입니다. 다른 단계도 확인해 보세요.'
      : total.delta === 0 && gained ? '증가분과 감소분이 같아 합계는 그대로입니다.'
        : total.delta === 0 ? '모든 항목에서 건수가 같습니다.'
          : `증가분 ${count(gained)} · 감소분 ${count(lost)}`;
  return h('section', { class: 'growth-card growth-overview', 'aria-label': group + '별 종합 분석' },
    h('div', { class: 'growth-total', 'aria-live': 'polite' },
      h('label', {}, '비교 단계', picker),
      h('div', {}, h('strong', { text: number(total.current) }), '건',
        colored(total.direction, signed(total.delta))),
      h('span', {}, `${prior} ${count(total.previous)} · ${directions[total.direction]} `,
        total.rate !== null ? colored(total.direction, rate(total.rate)) : null)),
    distribution(counts, rows.length, unit),
    h('div', { class: 'growth-summary' },
      h('h3', { text: metric.label + ' 종합 분석' }), h('p', { text: summary }),
      [leader, lag].filter(Boolean).map(row => h('p', { class: 'growth-extreme' },
        h('span', { text: row === leader ? '최대 증가' : '최대 감소' }),
        h('b', { text: pairName(row, group) }), colored(row.change.direction, signed(row.change.delta))))));
}

function stageChart(review, prior, chooseStage) {
  const max = Math.max(1, ...review.stages.flatMap(s => [s.previous, s.current]));
  function bar(value, series) {
    const fill = h('span', { class: series });
    fill.style.width = value * 100 / max + '%';
    return fill;
  }
  const chart = h('section', { class: 'growth-card growth-chart' },
    h('div', { class: 'growth-heading' }, h('h3', { text: '단계별 실적' }),
      h('div', { class: 'growth-legend' }, h('span', { text: prior }), h('span', { text: '기준 기간' }))),
    h('div', { class: 'growth-axis', 'aria-hidden': 'true' }, h('span', { text: '단계' }), h('span'),
      h('span', { text: prior }), h('span', { text: '기준' }), h('span', { text: '증감' })),
    review.stages.map(stage => h('button', {
      type: 'button', class: 'growth-line', 'aria-pressed': String(stage === review.selected),
      'aria-label': `${stage.label} 비교 · ${prior} ${count(stage.previous)}, 기준 기간 ${count(stage.current)}, 증감 ${signed(stage.delta)}`,
      onclick: () => chooseStage(stage.key),
    }, h('span', { text: stage.label }),
    h('span', { class: 'growth-bars', 'aria-hidden': 'true' }, bar(stage.previous, 'prior'), bar(stage.current, 'current')),
    h('span', { text: number(stage.previous) }), h('b', { text: number(stage.current) }),
    colored(stage.direction, (stage.delta > 0 ? '+' : '') + number(stage.delta)))),
    h('p', { class: 'muted', text: '단계를 누르면 해당 단계로 비교합니다. 각 단계의 도달일 기준 건수입니다.' }));
  // Keep all bars on one scale even when only a few rows reach six digits.
  chart.style.setProperty('--growth-number', number(max).length + 'ch');
  return chart;
}

function guidance(review, prior, group, breakdown) {
  const { stages, selected, rising, falling, next } = review;
  const missing = !stages.some(s => s.current) ? '기준 기간' : !stages.some(s => s.previous) ? prior : '';
  const step = nextStep(selected, breakdown);
  const more = rising[0], less = falling[0];
  const note = (title, text, glyph) => h('div', { class: 'growth-note' },
    icon(glyph), h('div', {}, h('h4', { text: title }), h('p', { text })));
  const stageText = stage => `${stage.label} ${count(stage.previous)} → ${count(stage.current)} (${signed(stage.delta)})`;
  const concerns = missing ? `${missing}에 기록된 실적이 없습니다. 누락된 기록이 있는지 먼저 확인하세요.`
    : less ? `${stageText(less)}. ${less.label} 단계의 진행 일정과 누락된 기록을 먼저 확인하세요.`
    : next ? `${stageText(next)}. 다음 단계로 이어질 일정과 담당자를 확인하세요.`
      : '줄어든 단계가 없습니다. 센터등록 전 단계의 진행 일정을 확인하세요.';
  const action = selected.key === 'findings' ? '활동 시간과 시간당 찾기를 비교해 다음 활동 시간대를 정해 보세요.'
    : `${stages[stages.indexOf(selected) - 1].label} 단계에서 ${selected.label} 일정이 잡히지 않은 대상을 점검하세요.`;
  const target = step.type === 'recover' ? `${prior} 수준을 회복하려면 ${count(-selected.delta)}이 더 필요합니다.`
    : step.type === 'group' ? `다른 실적이 유지되고 ${pairName(step.lag, group)} 실적이 ${prior} 수준으로 돌아오면 ${count(-step.lag.change.delta)}이 늘어납니다.`
      : '같은 일수 동안 현재보다 1건 더 늘리는 기준입니다.';
  const steady = stages.filter(s => s.direction === 'steady').length;
  const zero = stages.length - rising.length - falling.length - steady;
  return h('section', { class: 'growth-card growth-guidance' },
    h('h3', { text: '분석 및 지향점' }),
    note(`증가 ${rising.length}단계 · 유지 ${steady}단계 · 감소 ${falling.length}단계`,
      (more ? `가장 많이 늘어난 단계는 ${stageText(more)}입니다.` : '늘어난 단계가 없습니다.')
        + (zero ? ` 두 기간 모두 0건인 단계는 ${zero}개입니다.` : ''), 'activity'),
    note('우선 점검', concerns, 'search'),
    note(`다음 목표 제안 · ${selected.label} ${count(step.count)}`, target + ' ' + action, 'target'));
}

function comparisonTable(group, metric, prior, breakdown, onSelect) {
  const { rows } = breakdown;
  const filter = select([['', '전체 변화'], ...Object.entries(directions)], '', { 'aria-label': '변화 유형' });
  const peak = Math.max(1, ...rows.map(row => Math.abs(row.change.delta)));
  const body = h('div');
  function render() {
    const visible = rows.filter(row => !filter.value || row.change.direction === filter.value);
    const columns = [
      { label: group, render: row => h('button', { type: 'button', class: 'report-group-link',
        'aria-label': pairName(row, group) + ' 단계별 분석', onclick: event => onSelect(row, event.currentTarget) },
      group === '구역' ? row.district : row.group, group === '개인' ? h('small', { text: row.district }) : null) },
      { label: prior, render: row => number(row.change.previous) },
      { label: '기준 기간', render: row => h('b', { text: number(row.change.current) }) },
      { label: '증감', render: ({ change }) => {
        const mark = h('i');
        mark.style.width = (50 * Math.abs(change.delta) / peak) + '%';
        return h('span', { class: 'growth-difference', 'data-growth': change.direction },
          h('span', { 'aria-hidden': 'true' }, mark), h('strong', { text: signed(change.delta) }));
      } },
      { label: '증감률', render: row => rate(row.change.rate) },
      { label: '변화', render: row => colored(row.change.direction, directions[row.change.direction]) },
    ];
    clear(body).append(reportTable(group + '별 ' + metric.label + ' 증감', columns, visible, '해당하는 항목이 없습니다.'));
  }
  filter.addEventListener('change', render);
  render();
  return h('div', { class: 'growth-card growth-table' },
    h('div', { class: 'growth-heading' },
      h('span', { text: '표에서 이름을 선택하면 단계별 실적과 지향점을 볼 수 있습니다.' }), filter),
    body, h('p', { class: 'muted', text: `어느 한 기간이라도 단계 실적이 있는 항목을 표시합니다. ${prior} 0건의 증감률은 —로 표시합니다.` }));
}

export function growthReport(data, programId, saved, remember) {
  const group = names[programId];
  const pairs = pairGroups(data);
  const prior = data.period === 'week' ? '전주' : '전월';
  const picker = select(data.metrics.map(m => [m.key, m.label]), saved, { 'aria-label': '비교 단계' });
  const summary = h('div');
  const detail = h('div', { class: 'growth-detail', tabindex: '-1' });
  const table = h('div', { class: 'growth-comparison', tabindex: '-1' });
  let selected, trigger, breakdown;
  function showDetail(row, button) {
    selected = row;
    trigger = button;
    const pair = row || { current: data.current.total, previous: data.previous.total };
    const review = stageReview(pair, data.metrics, picker.value);
    clear(detail).append(h('div', { class: 'growth-heading' },
      h('h3', { text: row ? pairName(row, group) : '조회 범위 전체' }),
      !row && h('button', { type: 'button', class: 'report-group-link', onclick: () => {
        table.focus({ preventScroll: true });
        table.scrollIntoView({ block: 'start' });
      } }, group + '별 비교표', icon('down')),
      row && h('button', { class: 'btn small', type: 'button', text: '전체 분석으로', onclick: () => {
        showDetail();
        if (button?.isConnected) button.focus();
        else detail.focus();
      } })),
    h('div', { class: 'growth-panels' }, stageChart(review, prior, key => {
      picker.value = key;
      render();
      detail.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    }), guidance(review, prior, group, row ? null : breakdown)));
  }
  function render() {
    const metric = data.metrics.find(m => m.key === picker.value);
    breakdown = growthBreakdown(pairs, metric.key);
    remember(metric.key);
    clear(summary).append(overview(data, group, metric, breakdown, picker));
    showDetail(selected, trigger);
    clear(table).append(comparisonTable(group, metric, prior, breakdown, (row, button) => {
      showDetail(row, button);
      detail.focus({ preventScroll: true });
      detail.scrollIntoView({ block: 'start' });
    }));
  }
  picker.addEventListener('change', () => { render(); picker.focus({ preventScroll: true }); });
  render();
  return h('div', { class: 'growth-report' }, summary, detail, table);
}
