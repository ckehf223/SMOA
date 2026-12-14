import { clear, h } from '../js/ui.js';
import { reportCards, reportGrid, reportNumber } from './report-view.js';
import { styleStatusTabs } from './status-tabs.js';

const VIEWS = [
  { key: 'placeHours', title: '찾기 장소·시간별', tab: '장소·시간대', label: '장소·시간대',
    row: ({ place, hour }) => h('span', { class: 'finding-efficiency-place-hour' },
      h('strong', { text: place }), h('small', { text: hourLabel(hour) })) },
  { key: 'places', title: '찾기 장소별', tab: '장소별', label: '장소', row: ({ label }) => label },
  { key: 'hours', title: '찾기 시간별', tab: '시간대별', label: '시간대', row: ({ hour }) => hourLabel(hour) },
];

const countText = value => reportNumber(value) + '건';
const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
const rate = (value, total) => total > 0 ? percent.format(value / total) : '—';

function hourLabel(hour) {
  if (hour == null) return '시간 미입력';
  const label = String(hour).padStart(2, '0');
  return label + ':00–' + label + ':59';
}

function attainment(value, total) {
  return h('span', { class: 'finding-efficiency-attainment' },
    h('strong', { text: countText(value) }),
    h('span', { class: 'finding-efficiency-sort-separator', 'aria-hidden': 'true', text: ' · ' }),
    h('small', { text: rate(value, total) }));
}

export function findingEfficiency(analysis, viewState) {
  if (!document.querySelector('link[href="/assets/css/finding-efficiency.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/finding-efficiency.css' }));
  }
  const { findings, findA, habB } = analysis.total;
  const cards = reportCards([
    ['찾B 건수', countText(findings), null, 'target'],
    ['찾A 도달', countText(findA), '찾B 대비 ' + rate(findA, findings), 'flow'],
    ['합B 도달', countText(habB), '찾B 대비 ' + rate(habB, findings), 'flow'],
  ], '찾기 단계별 도달 요약');
  cards.classList.add('finding-efficiency-cards');
  const detail = h('div');
  const tabs = VIEWS.map(view => h('button', { type: 'button', class: 'btn', text: view.tab, onclick: () => show(view) }));
  const navigation = styleStatusTabs(h('div', { role: 'group', 'aria-label': '찾기효율 집계 기준' }, tabs));
  navigation.classList.add('finding-efficiency-tabs');

  function show(view) {
    viewState?.set('finding-efficiency.view', view.key);
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(VIEWS[index] === view)));
    const grid = reportGrid(view.title, [
      { label: view.label, render: view.row },
      { label: '찾B', render: ({ findings }) => countText(findings) },
      { label: '찾A 도달', render: ({ findA, findings }) => attainment(findA, findings) },
      { label: '합B 도달', render: ({ habB, findings }) => attainment(habB, findings) },
    ], analysis[view.key], '조회 조건에 해당하는 찾기 기록이 없습니다.');
    grid.classList.replace('table-wrap', 'finding-efficiency-scroll');
    clear(detail).append(h('h3', { text: view.title }), grid);
  }

  const remembered = viewState?.get('finding-efficiency.view');
  show(VIEWS.find(view => view.key === remembered) ?? VIEWS[0]);

  return h('section', { class: 'panel finding-efficiency', 'aria-label': '찾기효율분석' },
    h('header', {}, h('h2', { text: '찾기효율분석' }),
      h('p', { class: 'muted', text: '조회 기간에 찾은 대상자를 처음 찾은 장소와 시간으로 묶어, 종료일까지의 도달 건수와 찾B 대비 비율을 집계합니다.' })),
    cards, navigation, detail);
}
