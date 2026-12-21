import { action, districtKey, input, queryValues } from './business-ui.js';
import { openTelegram } from './after-telegram.js';
import { mobileRecordList } from './mobile-record-list.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { preserveScrollPosition } from '../js/scroll-position.js';
import { clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { styleStatusTabs } from './status-tabs.js';
import { seedQueryPeriod, calendarPeriod, weekNavigation } from './report-view.js';

const LABELS = { ORGANIZER: '주관자', PARTICIPANT: '활동자' };
const ROLE_PROGRAMS = { ORGANIZER: 'afterOrganizer', PARTICIPANT: 'afterParticipant' };
function canCorrectName(ctx, report) {
  const program = ROLE_PROGRAMS[report.role];
  return program && (ctx.programId === program ? ctx.permissions?.write : ctx.me?.permissions?.[program]?.write);
}
const SCORES = [['1', '1 아니다'], ['2', '2 때때로'], ['3', '3 그렇다']];
const CHECKS = [['yes', '예'], ['no', '아니오']];
const MAX_RANGES = 24;
const MAX_COUNT = 9_999_999_999_999;
const CSS_PATH = '/assets/css/after-report.css';
const VIEWS = {
  opinions: '분석 요약',
  records: '전체 기록',
  daily: '일별 활동 집계',
  monthly: '월별 찾기 실적',
  checklist: '체크리스트 분석',
  locations: '장소별 비교',
  slots: '타임별 비교',
};
const number = new Intl.NumberFormat('ko-KR');
const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });

function emptyChoice(label, values, attrs = {}) {
  return select([['', label], ...values], '', attrs);
}

function dialogWithTitle(ctx, title, trigger) {
  const heading = h('h3', { id: 'after-report-dialog-title', class: 'after-report-heading', text: title, tabindex: -1 });
  const content = h('div', { class: 'record-form' }, heading);
  const dialog = h('dialog', {
    class: 'record-dialog after-report-dialog', 'aria-labelledby': heading.id,
    onclose: () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    },
  }, content);
  ctx.container.append(dialog);
  return { dialog, heading, content };
}

function reportTable(columns, rows, label, emptyMessage) {
  const element = table(columns, rows, emptyMessage);
  element.setAttribute('role', 'region');
  element.setAttribute('aria-label', label);
  element.tabIndex = 0;
  return element;
}

function analysisTable(view, data) {
  if (view === 'locations' || view === 'slots') return breakdownTable(data[view] || [], VIEWS[view]);
  if (view === 'opinions') {
    const total = (key) => data.daily.reduce((sum, row) => sum + (row[key] || 0), 0);
    const questions = data.checklist.filter(row => row.total);
    const ordered = questions.slice().sort((a, b) => b.score3Rate - a.score3Rate);
    const strongest = ordered[0];
    const followUp = ordered.at(-1);
    const themes = data.opinionThemes || [];
    const opinionCount = data.opinionCount || 0;
    const overview = data.overview || {};
    const rate = (question) => percent.format(question.score3Rate / 100);
    return h('div', { class: 'after-report-insights' },
      h('div', { class: 'after-report-insight-cards' }, [
        ['활동일', overview.activeDays ?? data.daily.length, '일'], ['주관자 보고', total('organizerReports')], ['활동자 보고', total('participantReports')],
        ['주관자 보고의 전체 찾기', total('organizerFindings')], ['활동자 보고의 본인 찾기', total('participantFindings')],
        ['활동자 누적 활동시간', timeText(overview.participantMinutes), ''],
      ].map(([label, value, unit = '건']) => h('article', {}, h('span', { text: label }), h('strong', { text: typeof value === 'string' ? value : number.format(value) + unit })))),
      h('p', { class: 'muted after-report-analysis-note', text: '주관자의 전체 찾기와 활동자의 본인 찾기는 같은 실적이 포함될 수 있어 합산하지 않습니다. 활동시간은 보고된 시간 구간의 합계입니다.' }),
      h('section', {}, h('h4', { text: '함께 확인할 내용' }), h('ul', { class: 'after-report-review-points' },
        h('li', { text: `찾기 0건으로 보고한 주관자 ${number.format(overview.zeroFindingOrganizerReports || 0)}건, 활동자 ${number.format(overview.zeroFindingParticipantReports || 0)}건입니다. 아래 실제 의견과 함께 활동 상황을 확인하세요.` }),
        overview.personalFindingReports ? h('li', { text: `주관자 본인 찾기는 입력된 보고 ${number.format(overview.personalFindingReports)}건에서 ${number.format(overview.organizerPersonalFindings || 0)}건입니다. 전체 찾기와 구분해 집계했습니다.` }) : null,
        overview.unassignedReports ? h('li', { text: `구역이 연결되지 않은 보고 ${number.format(overview.unassignedReports)}건이 있습니다. 전체 기록에서 이름과 소속을 확인할 수 있습니다.` }) : null,
        overview.missingTimeReports ? h('li', { text: `유효한 활동시간이 없는 보고 ${number.format(overview.missingTimeReports)}건이 있습니다. 시간당 실적은 시간 입력을 확인한 뒤 비교하세요.` }) : null)),
      h('section', {}, h('h4', { text: '장소별 실적' }), breakdownTable((data.locations || []).slice(0, 6), '장소별 실적 상위 6곳'),
        h('p', { class: 'muted', text: '주관자 전체 찾기 순으로 표시합니다. 전체 장소와 타임은 각각의 비교 탭에서 볼 수 있습니다.' })),
      organizerChecks(data.organizerChecklist || []),
      h('section', {}, h('h4', { text: '활동자 체크리스트 해석' }),
        strongest ? h('p', { text: `‘${strongest.label}’에서 ‘그렇다’ 응답이 ${rate(strongest)}로 가장 높았습니다(응답 ${number.format(strongest.total)}건).` })
          : h('p', { class: 'muted', text: '조회 기간에 체크리스트 응답이 없습니다.' }),
        followUp && followUp.score3Rate < strongest.score3Rate ? h('p', {
          text: `‘${followUp.label}’의 ‘그렇다’ 비율은 ${rate(followUp)}입니다(응답 ${number.format(followUp.total)}건). 다음 활동 전에 이 항목의 진행 방식을 함께 점검해 보세요.`,
        }) : null, checklistDistribution(questions)),
      h('section', {}, h('h4', { text: '특이사항·비고의 주요 주제' }),
        h('p', { class: 'muted', text: opinionCount ? `의견이 입력된 보고 ${number.format(opinionCount)}건에서 정해진 주제별 키워드를 집계했습니다. 같은 보고가 여러 주제에 포함될 수 있습니다.` : '조회 기간에 입력된 의견이 없습니다.' }),
        themes.length ? h('ul', {}, themes.map(theme => h('li', {}, h('strong', { text: theme.label }), ' ',
          h('span', { text: number.format(theme.reports) + '건' })))) :
          opinionCount ? h('p', { class: 'muted', text: '반복해서 확인할 수 있는 분류 키워드가 없습니다.' }) : null,
        overview.unclassifiedOpinionReports ? h('p', { class: 'muted', text: `키워드로 분류되지 않은 의견 ${number.format(overview.unclassifiedOpinionReports)}건도 아래 원문에 포함됩니다.` }) : null),
      h('section', {}, h('h4', { text: '실제 활동 의견' }),
        h('p', { class: 'muted', text: '최근 활동일 순으로 최대 12건을 표시합니다. 의견은 작성된 내용이며, 긴 의견은 전체 기록에서 확인할 수 있습니다.' }),
        data.opinions?.length ? h('div', { class: 'after-report-opinion-list' }, data.opinions.map(row => h('article', {},
          h('header', {}, h('strong', { text: `${row.date} ${LABELS[row.role] || ''}` }), h('span', { class: 'muted', text: row.location || '장소 미입력' })),
          h('p', { class: 'after-report-opinion', text: row.text }),
          row.themes?.length ? h('small', { class: 'muted', text: row.themes.join(' · ') }) : null)))
          : h('p', { class: 'muted', text: '조회 기간에 작성된 활동 의견이 없습니다.' })));
  }
  const count = (key, label) => ({ label, render: (row) => h('span', { class: 'numeric', text: number.format(row[key]) }) });
  if (view === 'checklist') {
    return h('div', { class: 'after-report-checklist-sections' }, organizerChecks(data.organizerChecklist || []),
      h('section', {}, h('h4', { text: '활동자 응답 분포' }), checklistDistribution(data.checklist || []), reportTable([
      { label: '체크리스트 항목', key: 'label' },
      count('score1', '아니다'), count('score2', '때때로'), count('score3', '그렇다'), count('total', '응답 수'),
      { label: '그렇다 비율', render: ({ score3Rate }) => h('span', {
        class: 'numeric', text: score3Rate == null ? '—' : percent.format(score3Rate / 100),
      }) },
    ], data.checklist.some(({ total }) => total > 0) ? data.checklist : [], VIEWS[view], '조회 조건에 맞는 활동자 응답이 없습니다.')));
  }
  const daily = view === 'daily';
  return reportTable([
    { label: daily ? '활동일' : '활동월', key: 'period' },
    count('organizerFindings', '전체 찾기 (주관자 보고)'), count('participantFindings', '본인 찾기 (활동자 보고)'),
    count('organizerReports', '주관자 보고 수'), count('participantReports', '활동자 보고 수'),
    ...(daily ? [count('headcount', '실제 참여 인원')] : []),
  ], data[view], VIEWS[view], '조회 조건에 맞는 활동 집계가 없습니다.');
}

function timeText(minutes) {
  if (!minutes) return '—';
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours ? number.format(hours) + '시간' : '', rest ? rest + '분' : ''].filter(Boolean).join(' ');
}

function breakdownTable(rows, label) {
  return reportTable([
    { key: 'label', label: '장소 / 타임' },
    { label: '주관자 보고', render: row => number.format(row.organizerReports) + '건' },
    { label: '전체 찾기', render: row => number.format(row.organizerFindings) + '건' },
    { label: '활동자 보고', render: row => number.format(row.participantReports) + '건' },
    { label: '본인 찾기', render: row => number.format(row.participantFindings) + '건' },
    { label: '활동자 누적 시간', render: row => timeText(row.participantMinutes) },
    { label: '활동자 시간당 찾기', render: row => row.participantMinutes > 0 && row.participantTimedReports === row.participantReports
      ? number.format(Math.round(row.participantFindings * 600 / row.participantMinutes) / 10) + '건' : '—' },
  ], rows, label, '조회 조건에 맞는 사후 보고가 없습니다.');
}

function organizerChecks(rows) {
  return h('section', { class: 'after-report-organizer-checks' }, h('h4', { text: '주관자 준비와 진행' }),
    rows.some(row => row.total) ? h('div', { class: 'after-report-check-distribution' }, rows.map(row => h('article', {},
      h('strong', { text: row.label }),
      h('div', { class: 'after-report-check-stats' }, h('span', { text: `예 ${number.format(row.yes)}건` }), h('span', { text: `아니오 ${number.format(row.no)}건` }),
        row.unanswered ? h('span', { text: `미응답 ${number.format(row.unanswered)}건` }) : null,
        h('strong', { text: row.yesRate == null ? '응답 없음' : percent.format(row.yesRate / 100) })),
      h('progress', { value: row.yes || 0, max: Math.max(1, row.yes + row.no), 'aria-label': row.label + ' 예 응답 비율' }))))
      : h('p', { class: 'muted', text: '조회 기간에 주관자 체크리스트 응답이 없습니다.' }));
}

function checklistDistribution(rows) {
  const answered = rows.filter(row => row.total > 0);
  if (!answered.length) return h('p', { class: 'muted', text: '조회 기간에 활동자 응답이 없습니다.' });
  const labels = ['아니다', '때때로', '그렇다'];
  const swatch = index => h('span', { class: `after-report-score-swatch after-report-score-${index + 1}`, 'aria-hidden': 'true' });
  return h('div', { class: 'after-report-response-distribution' },
    h('div', { class: 'after-report-score-legend', role: 'group', 'aria-label': '활동자 응답 색상 범례' },
      labels.map((label, index) => h('span', {}, swatch(index), label))),
    h('div', { class: 'after-report-check-distribution' }, answered.map(row => {
      const responses = [row.score1, row.score2, row.score3].map((count, index) => ({
        count, index, label: labels[index], rate: percent.format(count / row.total),
      }));
      return h('article', {},
        h('header', { class: 'after-report-response-heading' }, h('strong', { text: row.label }),
          h('span', { class: 'muted', text: `응답 ${number.format(row.total)}건` })),
        h('div', { class: 'after-report-score-track', role: 'img',
          'aria-label': `${row.label} · 응답 ${number.format(row.total)}건 · ` + responses.map(({ label, count, rate }) => `${label} ${number.format(count)}건 ${rate}`).join(', ') },
        responses.map(({ count, index, label, rate }) => {
          const segment = h('span', { class: `after-report-score-${index + 1}`, title: `${label} ${number.format(count)}건 (${rate})`, 'aria-hidden': 'true' });
          // Individual CSS properties work with the existing CSP; a style attribute is blocked.
          segment.style.flexGrow = String(count);
          return segment;
        })),
        h('div', { class: 'after-report-response-stats' }, responses.map(({ count, index, label, rate }) =>
          h('div', {}, h('span', { class: 'after-report-response-label' }, swatch(index), label),
            h('strong', { text: rate }), h('span', { class: 'muted', text: `${number.format(count)}건` })))));
    })),
    h('p', { class: 'muted after-report-response-note', text: '비율은 각 문항의 실제 응답 수를 기준으로 표시합니다.' }));
}

export async function mount(ctx) {
  const root = ctx.container;
  const base = `/api/programs/${ctx.programId}`;
  const organizer = ctx.programId === 'afterOrganizer';
  const all = ctx.programId === 'afterAll';
  if (!document.querySelector(`link[href="${CSS_PATH}"]`)) {
    document.head.append(h('link', { rel: 'stylesheet', href: CSS_PATH }));
  }
  root.classList.add('after-report');
  root.append(notice('info', '사후 조회 조건을 불러오는 중입니다.'));
  const options = await ctx.api.get(`${base}/options`);
  if (!root.isConnected) return;
  const districtChoices = options.districts.map((district) => [districtKey(district), district.label]);
  const districtLabels = new Map(districtChoices);
  const districtLabel = (report) => districtLabels.get(districtKey(report)) ?? report.districtCode ?? '미지정';
  const from = input('from', '', { type: 'date', min: '0001-01-01', max: '9999-12-31' });
  const to = input('to', '', { type: 'date', min: '0001-01-01', max: '9999-12-31' });
  function updateDateBounds() {
    from.max = to.value;
    to.min = from.value;
  }
  from.addEventListener('input', updateDateBounds);
  to.addEventListener('input', updateDateBounds);
  const scope = emptyChoice('권한 내 전체 구역', districtChoices, { name: 'scope' });
  const name = all ? null : input('name', '', { type: 'search', placeholder: '이름 일부 입력', maxlength: 80 });
  const status = h('div');
  const views = all ? Object.entries(VIEWS) : [['records', '사후 보고 목록']];
  const tabs = all ? h('div', { class: 'after-report-tabs', role: 'tablist', 'aria-label': '전체 사후 보기' }) : null;
  const results = new Map();
  const tabButtons = new Map();
  const defaultView = all ? 'opinions' : 'records';
  const rememberedView = ctx.initialQuery?.get('tab') || ctx.viewState?.get('after.view',defaultView);
  let activeView = views.some(([key]) => key === rememberedView) ? rememberedView : defaultView;
  const weekStart = (await ctx.api.get('/api/auth/calendar').catch(() => null))?.weekStart ?? 0;
  if (!root.isConnected) return;
  seedQueryPeriod(ctx,'after.filters',{from,to},{weekStart});
  let applied = {};
  let requestId = 0;
  const sizeKey = `${ctx.programId}:사후 보고 목록`;
  let size = readTablePageSize(sizeKey, 50);
  const listCount = h('span', { class: 'muted after-report-list-count' });
  const listContent = h('div');
  const sizeControl = tablePageSizeSelect(sizeKey, size, (value) => {
    size = value;
    void load(1);
  });

  function selectView(view, focus = false) {
    if (view !== activeView) {
      results.get(activeView).hidden = true;
      tabButtons.get(activeView).setAttribute('aria-selected', 'false');
      tabButtons.get(activeView).tabIndex = -1;
      activeView = view;
      ctx.viewState?.set('after.view',view);
      tabButtons.get(view).setAttribute('aria-selected', 'true');
      tabButtons.get(view).tabIndex = 0;
      void load(1, false, false);
    }
    if (focus) tabButtons.get(view).focus();
  }

  views.forEach(([view, label], index) => {
    const active = view === activeView;
    const tabId = `after-report-tab-${view}`;
    const panelAttrs = all ? { id: `after-report-panel-${view}`, role: 'tabpanel', 'aria-labelledby': tabId } : {};
    const panel = h('section', { class: 'panel after-report-list', ...panelAttrs, hidden: !active, 'aria-live': 'polite' });
    if (view === 'records') panel.append(
      h('header', { class: 'after-report-list-header' },
        h('div', { class: 'after-report-list-title' }, h('h3', { text: '사후 보고 목록' }), listCount),
        h('div', { class: 'actions' }, sizeControl)), listContent);
    results.set(view, panel);
    if (!tabs) return;
    const button = h('button', {
      type: 'button', class: 'btn', id: tabId, role: 'tab', 'aria-controls': panel.id,
      'aria-selected': String(active), tabindex: active ? 0 : -1, text: label,
      onclick: () => selectView(view),
      onkeydown: (event) => {
        const positions = {
          ArrowLeft: (index + views.length - 1) % views.length,
          ArrowRight: (index + 1) % views.length,
          Home: 0,
          End: views.length - 1,
        };
        const next = positions[event.key];
        if (!Number.isInteger(next)) return;
        event.preventDefault();
        selectView(views[next][0], true);
      },
    });
    button.prepend(icon({ opinions: 'activity', records: 'file', daily: 'activity', monthly: 'target', checklist: 'check' }[view]));
    tabButtons.set(view, button);
    tabs.append(button);
  });

  function apply() {
    updateDateBounds();
    to.setCustomValidity(from.value && to.value && from.value > to.value ? '종료일은 시작일과 같거나 이후여야 합니다.' : '');
    if (!filters.reportValidity()) return;
    applied = queryValues(filters);
    filterBinding?.capture();
    void load(1);
  }

  const canWrite = ctx.permissions?.write && !all;
  const filters = h('form', { class: 'panel row dashboard-reading-filters after-report-filters', 'aria-label': '사후 조회 조건', novalidate: true, onsubmit: (event) => {
    event.preventDefault();
    apply();
  } },
  h('fieldset', { class:'report-period after-report-date-range' },h('legend',{text:'조회 기간'}),
    h('div',{class:'report-date-pair'},field('활동 시작일',from),field('활동 종료일',to))),field('구역', scope),
  name ? field('인도자', name) : null,
  h('div',{class:'after-report-filter-actions'},
  h('div', { class: 'actions after-report-periods', 'aria-label': '빠른 기간 선택' },
    ...weekNavigation(from, to, { weekStart }, apply),
    [['yesterday', '어제'], ['today', '오늘'], ['week', '금주'], ['month', '금월']].map(([period, label]) =>
    action(label, () => {
      [from.value, to.value] = calendarPeriod(period, weekStart);
      for(const control of [from,to])control.dispatchEvent(new Event('input',{bubbles:true}));
      apply();
    }, 'small'))),
  h('div',{class:'actions after-report-query-actions'},
    h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '조회'),
    action('초기화', () => { filters.reset(); seedQueryPeriod(ctx,'after.filters',{from,to},{weekStart}); apply(); }))));
  const filterBinding = ctx.viewState?.bind('after.filters',{from,to,scope,...(name?{name}:{})},{afterRestore:updateDateBounds});
  if (ctx.initialQuery) {
    for (const [key,control] of [['from',from],['to',to],['name',name]]) if (control && ctx.initialQuery.has(key)) control.value = ctx.initialQuery.get(key);
    const region=ctx.initialQuery.get('regionCode'), district=ctx.initialQuery.get('districtCode');
    if (region && district && districtLabels.has(JSON.stringify([region,district]))) scope.value=JSON.stringify([region,district]);
  }
  updateDateBounds();filterBinding?.capture();
  applied = queryValues(filters);
  if (canWrite) {
    const add = action('보고 등록', (event) => {
      showEditor(ctx, options, districtChoices, scope.value, organizer, event.currentTarget, () => load(1));
    }, 'primary');
    add.prepend(icon('plus'));
    (ctx.pageActions || filters).append(add);
  }
  if (all && options.canSchedule) {
    (ctx.pageActions || filters).append(action('텔레그램 연동', () => openTelegram(ctx)));
  }
  if (tabs) styleStatusTabs(tabs);
  clear(root).append(filters, ...[tabs, status, ...results.values()].filter(Boolean));

  function load(page, focusPage = false, keepScroll = true) {
    const operation = () => loadResults(page, focusPage);
    return keepScroll ? preserveScrollPosition(root, operation) : operation();
  }

  async function loadResults(page, focusPage) {
    const token = ++requestId;
    const view = activeView;
    const result = results.get(view);
    const records = view === 'records';
    const params = new URLSearchParams(records ? { page, size } : {});
    Object.entries(applied).forEach(([key, value]) => { if (value) params.set(key, value); });
    const query = params.size ? `?${params}` : '';
    clear(status).append(notice('info', records ? '사후 보고를 조회하는 중입니다.' : '사후 보고를 집계하는 중입니다.'));
    if (!focusPage && (!records || !sizeControl.contains(document.activeElement))) result.hidden = true;
    result.setAttribute('aria-busy', 'true');
    try {
      const data = await ctx.api.get(`${base}/${records ? 'page' : 'analysis'}${query}`);
      if (token !== requestId || !root.isConnected) return;
      const restorePageFocus = focusPage && (listContent.querySelector('nav')?.contains(document.activeElement)
        || status.contains(document.activeElement) || document.activeElement === document.body);
      if (records) {
        const pages = Math.max(1, Math.ceil(data.total / data.size));
        if (data.page > pages) return loadResults(pages, focusPage);
        renderList(data, pages);
      } else clear(result).append(
        h('header', { class: 'after-report-list-header' }, h('h3', { text: VIEWS[view] })),
        analysisTable(view, data),
      );
      clear(status);
      result.hidden = false;
      if (restorePageFocus) (listContent.querySelector('nav:not([hidden]) [aria-current="page"]') || sizeControl.querySelector('select')).focus({ preventScroll: true });
    } catch (error) {
      if (token !== requestId || !root.isConnected) return;
      clear(status).append(notice('error', errorMessage(error)), action('다시 시도', () => load(page, focusPage)));
    } finally {
      if (token === requestId || view !== activeView) result.removeAttribute('aria-busy');
    }
  }

  function renderList({ items, total, page }, pages) {
    const columns = [
      { label: '활동일', key: 'date' },
      { label: '구역', render: districtLabel },
      ...(all ? [{ label: '구분', render: (report) => LABELS[report.role] }] : []),
      { label: '타임', key: 'slot' },
      { label: '활동 장소', key: 'location' },
      { label: '성명', key: 'name' },
      { label: organizer ? '전체 찾기' : '찾기', key: 'findings' },
      { label: '관리', render: (report) => h('div', { class: 'actions' },
        action('상세 보기', (event) => showReport(ctx, options, report, districtLabel(report), event.currentTarget, () => load(page)), 'small'),
        canCorrectName(ctx, report) ? action('이름 수정', (event) => showNameCorrection(ctx, options, report, event.currentTarget, () => load(page)), 'small') : null) },
    ];
    const list = mobileRecordList(reportTable(columns, items, '사후 보고 조회 결과', '조회 조건에 맞는 보고가 없습니다.'),
      columns.findIndex(({ key }) => key === 'name'));
    list.dataset.tablePaging = 'external';
    list.id = ctx.programId + '-report-rows';
    listCount.textContent = `${total.toLocaleString('ko-KR')}건`;
    clear(listContent).append(list, tablePagination({ page, pages, controls: list.id,
      label: '사후 보고 목록 페이지', onPage: value => load(value, true) }));
  }

  await load(1);
}

function showReport(ctx, options, report, district, trigger, refresh) {
  const organizer = report.role === 'ORGANIZER';
  const { dialog, heading, content } = dialogWithTitle(ctx, `${LABELS[report.role]} 사후 보고`, trigger);
  const rows = [['활동일', report.date], ['구역', district], ['타임', report.slot],
    ['활동 장소', report.location], ['성명', report.name],
    ...(organizer && report.potionName ? [['물약 포지션', report.potionName]] : [])];
  const outcomes = organizer ? [['활동자 수', report.headcount], ['전체 찾기', report.findings],
    ['본인 찾기', report.personalFindings]] : [['본인 찾기', report.findings]];
  const questions = organizer ? options.organizerChecks : options.participantChecks;
  const answers = organizer ? report.organizerChecklist : report.participantScores;
  const labels = organizer ? { true: '예', false: '아니오' } : Object.fromEntries(SCORES);
  content.append(
    h('div', { class: 'after-report-insight-cards' }, outcomes.map(([label, value]) =>
      h('article', {}, h('span', { text: label }), h('strong', { text: value == null ? '—' : number.format(value) })))),
    h('dl', { class: 'after-report-details' }, rows.map(([label, value]) =>
      h('div', { class: 'after-report-detail-pair' }, h('dt', { text: label }), h('dd', { text: value ?? '—' })))),
    h('section', { class: 'after-report-detail-section' },
      h('h4', { text: organizer ? '주관 시간' : '활동 시간' }),
      report.timeRanges?.length ? h('ul', { class: 'after-report-time-summary' },
        report.timeRanges.map(({ start, end }) => h('li', { text: `${start} – ${end}` }))) :
        h('p', { class: 'muted', text: '미입력' })),
    h('h4', { text: organizer ? '주관자 체크리스트' : '활동 체크리스트' }),
    h('ol', { class: 'after-report-check-results' }, questions.map((question, index) =>
      h('li', {}, h('span', { text: question }), h('strong', { class: 'badge', text: labels[answers?.[index]] ?? '—' })))),
    h('section', { class: 'after-report-detail-section' }, h('h4', { text: organizer ? '특이사항' : '비고' }),
      h('p', { class: 'after-report-opinion', text: (organizer ? report.notes : report.remarks) || '미입력' })),
    h('div', { class: 'record-dialog-actions actions' },
      canCorrectName(ctx, report) ? action('이름 수정', () => {
        dialog.addEventListener('close', () => showNameCorrection(ctx, options, report, trigger, refresh), { once: true });
        dialog.close();
      }) : null,
      action('닫기', () => dialog.close(), 'primary')),
  );
  dialog.showModal();
  heading.focus();
}

async function showNameCorrection(ctx, options, report, trigger, refresh) {
  const { dialog, heading, content } = dialogWithTitle(ctx, `${LABELS[report.role]} 이름 수정`, trigger);
  const status = h('div', { role: 'status' }, notice('info', '활동일 기준 명부를 불러오는 중입니다.'));
  const previous = h('p', { class: 'after-report-name-before' });
  const query = input('memberSearch', '', { type: 'search', placeholder: '이름 또는 구역 검색', maxlength: 80 });
  const member = select([['', '구성원 선택']], '', { name: 'memberId', required: true, disabled: true });
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '반영하기', disabled: true });
  const cancel = action('취소', () => dialog.close());
  const fields = h('fieldset', { class: 'after-report-name-fields' }, field('구성원 검색', query), field('수정할 이름', member));
  let source;
  let members = [];
  let busy = false;
  const labels = new Map(options.districts.map(district => [districtKey(district), district.label]));
  const normalize = value => String(value || '').normalize('NFKC').replace(/\s+/g, '').toLocaleLowerCase('ko-KR');
  function renderChoices() {
    const selected = member.value;
    const term = normalize(query.value);
    const visible = members.filter(row => normalize(row.label).includes(term));
    member.replaceChildren(h('option', { value: '', text: visible.length ? '구성원 선택' : '검색 결과가 없습니다.' }),
      ...visible.map(row => h('option', { value: row.id, text: row.label })));
    member.value = visible.some(row => row.id === selected) ? selected : '';
    submit.disabled = busy || !source?.activityRows || !member.value;
  }
  query.addEventListener('input', renderChoices);
  member.addEventListener('change', () => { submit.disabled = busy || !source?.activityRows || !member.value; });
  const form = h('form', { class: 'after-report-name-form', onsubmit: async event => {
    event.preventDefault();
    if (busy || submit.disabled || !form.reportValidity()) return;
    const selectedId = member.value;
    busy = true;
    fields.disabled = true;
    submit.disabled = cancel.disabled = true;
    clear(status);
    try {
      const applied = await ctx.api.post(`/api/programs/${ROLE_PROGRAMS[report.role]}/items/${encodeURIComponent(report.id)}/name`,
        { memberId: selectedId, revision: source.revision });
      dialog.close();
      ctx.toast(`이름을 수정하고 활동기록 ${number.format(applied.activityRows)}건에 반영했습니다.`, 'ok');
    } catch (error) {
      clear(status).append(notice('error', errorMessage(error)));
      busy = false;
      fields.disabled = false;
      cancel.disabled = false;
      renderChoices();
      return;
    }
    try { await refresh(); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  } }, previous,
  h('p', { class: 'after-report-hint', text: '활동일 명부에서 올바른 구성원을 선택하세요. 선택한 이름과 소속을 사후 보고 및 연결된 활동기록에 함께 반영합니다.' }),
  fields, status, h('div', { class: 'record-dialog-actions actions' }, cancel, submit));
  content.append(form);
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.showModal();
  heading.focus();
  try {
    const data = await ctx.api.get(`/api/programs/${ROLE_PROGRAMS[report.role]}/items/${encodeURIComponent(report.id)}/name-options`);
    if (!dialog.isConnected) return;
    source = data.source;
    previous.textContent = `${source.date} · 현재 이름: ${source.name}`;
    members = data.members.map(row => ({ ...row, label: `${row.name} · ${labels.get(districtKey(row)) || row.districtCode}${row.className ? ` · ${row.className}${String(row.className).endsWith('반') ? '' : '반'}` : ''}` }));
    const duplicates = new Map();
    members.forEach(row => duplicates.set(row.label, (duplicates.get(row.label) || 0) + 1));
    members.forEach(row => { if (duplicates.get(row.label) > 1) row.label += ` · 구성원번호 ${row.id}`; });
    member.disabled = false;
    clear(status).append(notice(source.activityRows ? 'info' : 'warn', source.activityRows
      ? `연결된 활동기록 ${number.format(source.activityRows)}건에도 함께 반영됩니다.`
      : '연결된 활동기록이 없습니다. 관리자에게 확인해 주세요.'));
    renderChoices();
    query.focus();
  } catch (error) {
    if (dialog.isConnected) clear(status).append(notice('error', errorMessage(error)));
  }
}

function formSection(title, ...elements) {
  return h('fieldset', { class: 'after-report-form-section' }, h('legend', { text: title }), ...elements);
}

function countField(name, required) {
  return input(name, '', { type: 'text', inputmode: 'numeric', maxlength: 13, required });
}

function checklist(questions, organizer) {
  const choices = organizer ? CHECKS : SCORES;
  return questions.map((question, index) => h('fieldset', { class: 'after-report-question' },
    h('legend', { text: `${index + 1}. ${question}` }),
    h('div', { class: 'after-report-choices' }, choices.map(([value, label]) =>
      h('label', { class: 'after-report-choice' }, input(`answer${index}`, value, { type: 'radio', required: true }), label)))));
}

function trimText(control) {
  const value = control.value.trim();
  control.setCustomValidity(value || !control.required ? '' : '내용을 입력해 주세요.');
  return value;
}

function readCount(control) {
  const value = control.value;
  if (!value && !control.required) {
    control.setCustomValidity('');
    return null;
  }
  const count = Number(value);
  control.setCustomValidity(/^[0-9]+$/.test(value) && count <= MAX_COUNT ? '' : '0 이상의 정수로 입력해 주세요.');
  return count;
}

function clockValue(control) {
  const value = control.value;
  const match = /^([0-9]{1,2}):?([0-5][0-9])$/.exec(value);
  const time = match && Number(match[1]) <= 23 ? `${match[1].padStart(2, '0')}:${match[2]}` : '';
  control.setCustomValidity(!value || time ? '' : '00:00부터 23:59 사이의 시간을 입력해 주세요.');
  return time;
}

function timeField(organizer) {
  const rows = [];
  const host = h('div');
  const addButton = action('시간 추가', () => addRow(true));

  function addRow(removable) {
    function timeInput() {
      const control = input('', '', {
        type: 'text', inputmode: 'numeric', maxlength: 5, placeholder: '00:00',
        autocomplete: 'off', required: true,
      });
      control.addEventListener('blur', () => {
        const time = clockValue(control);
        if (time) control.value = time;
      });
      return control;
    }
    const start = timeInput();
    const end = timeInput();
    const remove = action('삭제', () => {
      rows.splice(rows.indexOf(entry), 1);
      row.remove();
      addButton.disabled = false;
      addButton.focus();
    }, 'small');
    remove.setAttribute('aria-label', '이 활동 시간 구간 삭제');
    const row = h('div', { class: 'after-report-time-row' }, field('시작시간', start), field('종료시간', end), removable ? remove : null);
    const entry = { start, end };
    rows.push(entry);
    host.append(row);
    addButton.disabled = rows.length >= MAX_RANGES;
    if (removable) start.focus();
  }

  addRow(false);
  const element = h('fieldset', { class: 'after-report-time-field' }, h('legend', { text: organizer ? '주관 시간' : '활동 시간' }),
    h('p', { class: 'after-report-hint', text: '24시간제 · 1530 → 15:30' }), host,
    organizer ? null : h('div', { class: 'after-report-time-actions' }, addButton));
  return { element, values: () => rows.map(({ start, end }) => {
    const range = { start: clockValue(start), end: clockValue(end) };
    if (range.start && range.end && range.start >= range.end) {
      end.setCustomValidity('종료시간은 시작시간보다 늦어야 합니다.');
    }
    return range;
  }) };
}

function showEditor(ctx, options, districts, scope, organizer, trigger, refresh) {
  const { dialog, heading, content } = dialogWithTitle(ctx, organizer ? '주관자 보고 등록' : '활동자 보고 등록', trigger);
  const date = input('date', '', { type: 'date', min: '0001-01-01', max: '9999-12-31', required: true });
  const slots = organizer ? options.slots.filter((slot) => slot !== '4타임') : options.slots;
  const slot = emptyChoice('타임 선택', slots, { required: true });
  const district = select([['', '구역 선택'], ...districts], scope || (districts.length === 1 ? districts[0][0] : ''), { required: true });
  const location = emptyChoice('활동 장소 선택', [...options.locations, ['__custom', '직접 입력']], { required: true });
  const customLocation = input('customLocation', '', { type: 'text', maxlength: 80 });
  const customField = field('활동 장소 직접 입력', customLocation);
  customField.hidden = true;
  customLocation.disabled = true;
  location.addEventListener('change', () => {
    const custom = location.value === '__custom';
    customField.hidden = !custom;
    customLocation.disabled = !custom;
    customLocation.required = custom;
    if (custom) customLocation.focus();
  });
  const name = input('name', '', { type: 'text', maxlength: 80, autocomplete: 'name', required: true });
  const potion = input('potionName', '', { type: 'text', maxlength: 80 });
  const time = timeField(organizer);
  const headcount = countField('headcount', organizer);
  const findings = countField('findings', true);
  const personal = countField('personalFindings', false);
  const notes = h('textarea', { rows: 3, maxlength: 1500 });
  const questions = organizer ? options.organizerChecks : options.participantChecks;
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '사후 보고 저장' });
  const cancel = action('취소', () => dialog.close());
  const status = h('div', { role: 'alert' });

  const form = h('form', { novalidate: true, onsubmit: save },
    formSection('활동 정보',
      h('div', { class: 'after-report-fields' },
        field('활동일', date), field(organizer ? '주관 타임' : '활동 타임', slot), field('구역', district),
        field('활동 장소', location), customField, field(organizer ? '주관자 성명' : '활동자 성명', name),
        organizer ? field('물약 포지션 (선택)', potion) : null), time.element),
    formSection(organizer ? '주관자 체크리스트' : '활동 체크리스트', ...checklist(questions, organizer)),
    formSection('활동 결과',
      h('div', { class: 'after-report-fields' },
        organizer ? field('활동자 수', headcount) : null,
        field(organizer ? '전체 찾기 건수' : '본인 찾기 건수', findings),
        organizer ? field('본인 찾기 건수 (선택)', personal) : null),
      field(organizer ? '특이사항 (선택)' : '비고 (선택)', notes)),
    status,
    h('div', { class: 'record-dialog-actions actions' }, cancel, submit));
  if (organizer) {
    content.append(h('p', { class: 'after-report-hint', text: '같은 활동일·구역·타임으로 저장하면 기존 주관자 보고를 갱신합니다.' }));
  }
  content.append(form);
  dialog.addEventListener('cancel', (event) => { if (submit.disabled) event.preventDefault(); });
  dialog.showModal();
  heading.focus();

  async function save(event) {
    event.preventDefault();
    if (submit.disabled) return;
    const custom = location.value === '__custom';
    const payload = {
      date: date.value, slot: slot.value, name: trimText(name),
      location: custom ? trimText(customLocation) : location.value,
      timeRanges: time.values(), findings: readCount(findings),
    };
    if (organizer) {
      payload.headcount = readCount(headcount);
      payload.personalFindings = readCount(personal);
    }
    if (!form.reportValidity()) return;
    [payload.regionCode, payload.districtCode] = JSON.parse(district.value);
    const answers = new FormData(form);
    const selections = questions.map((_, index) => answers.get(`answer${index}`));
    if (organizer) {
      payload.organizerChecklist = selections.map((value) => value === 'yes');
      payload.potionName = potion.value.trim() || null;
      payload.notes = notes.value.trim() || null;
    } else {
      payload.participantScores = selections.map(Number);
      payload.remarks = notes.value.trim() || null;
    }
    const enabled = [...form.querySelectorAll('input, select, textarea, button')].filter(control => !control.disabled);
    const label = submit.textContent;
    enabled.forEach(control => { control.disabled = true; });
    submit.textContent = '저장 중…';
    status.textContent = '사후 보고를 저장하고 있습니다.';
    form.setAttribute('aria-busy', 'true');
    try {
      await ctx.api.post(`/api/programs/${ctx.programId}/items`, payload);
    } catch (error) {
      if (!dialog.isConnected) return;
      status.textContent = errorMessage(error);
      return;
    } finally {
      form.removeAttribute('aria-busy');
      enabled.forEach(control => { control.disabled = false; });
      submit.textContent = label;
    }
    if (!dialog.isConnected) return;
    dialog.close();
    ctx.toast('사후 보고를 저장했습니다.', 'ok');
    await refresh();
  }
}
