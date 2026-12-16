import { preserveScrollPosition } from '../js/scroll-position.js';
import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { calendarPeriod, reportCards, reportExport, reportGrid, useReportLayout, weekNavigation } from './report-view.js';
import { findingChart } from './finding-chart.js';
import { styleStatusTabs } from './status-tabs.js';

const BASE = '/api/programs/findingStats';
const col = (key, label) => ({ key, label });
const today = () => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date());
const hourLabel = (hour) => `${String(hour).padStart(2, '0')}시`;
const formatting = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const number = (n) => Number.isFinite(n) ? formatting.format(n) : '—';
const count = (n) => Number.isFinite(n) ? `${number(n)}건` : '—';
const percent = (n, total) => Number.isFinite(n) && total > 0 ? `${number(n * 100 / total)}%` : '—';
const button = (text, onclick) => h('button', { class: 'btn', type: 'button', text, onclick });

function panel(title, content) {
  return h('section', { class: 'panel' }, h('h3', { text: title }), content);
}

export async function mount(ctx) {
  useReportLayout(ctx.container);
  if (!document.querySelector('link[href="/assets/css/analysis-detail.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/analysis-detail.css' }));
  }
  ctx.container.classList.add('detail-analysis', 'finding-analysis');
  const [districts, calendar] = await Promise.all([ctx.api.get(`${BASE}/options`), ctx.api.get('/api/auth/calendar')]);
  if (!ctx.container.isConnected) return;
  const end = today();
  const [weekFrom, weekTo] = calendarPeriod('week', calendar.weekStart, end);
  const from = h('input', { type: 'date', value: weekFrom });
  const to = h('input', { type: 'date', value: weekTo });
  const dateBounds = () => { from.max = to.value; to.min = from.value; };
  from.addEventListener('input', dateBounds);
  to.addEventListener('input', dateBounds);
  dateBounds();
  const district = select([['', '전체 구역'], ...districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name])], '',
    { 'aria-label': '구역' });
  const savedJobOptions = ctx.viewState?.get('finding.job-options', []) || [];
  const jobOptions = Array.isArray(savedJobOptions) ? savedJobOptions.filter(row => typeof row?.value === 'string' && row.value.length <= 60
    && typeof row.label === 'string' && row.label.length <= 120) : [];
  const job = select([['', '전체 직업구분'], ...jobOptions.map(row => [row.value, row.label])], '', { 'aria-label': '주관자 직업구분' });
  const remembered = ctx.viewState?.bind('finding.filters', { from, to, district, job }, { afterRestore: dateBounds });
  const content = h('div', { class: 'detail-results' });
  const status = h('div');
  const detail = h('div');
  const submit = h('button', { class: 'btn primary', type: 'submit', text: '조회' });
  let latest = 0;
  let lastQuery = null;
  const display = ctx.viewState?.get('finding.display', {}) || {};
  let active = Number.isInteger(display.active) && display.active >= 0 && display.active < 4 ? display.active : 0;
  let includeEmptyHours = display.includeEmptyHours === true;
  let labels = Object.fromEntries(jobOptions.map(row => [row.value, row.label]));
  const rememberDisplay = () => ctx.viewState?.set('finding.display', { active, includeEmptyHours });
  const jobLabel = code => labels[code] || ({ __unclassified__: '미입력' })[code] || code;

  function query() {
    const values = new URLSearchParams();
    for (const [key, control] of Object.entries({ from, to, job })) if (control.value) values.set(key, control.value);
    if (district.value) {
      const [region, code] = JSON.parse(district.value);
      values.set('regionCode', region);
      values.set('districtCode', code);
    }
    return values;
  }

  function load(...args) { return preserveScrollPosition(ctx.container, () => loadData(...args)); }
  async function loadData() {
    remembered?.capture();
    if (!from.validity.valid || !to.validity.valid) {
      clear(status).append(notice('error', '시작일은 종료일 이전으로 선택해 주세요.'));
      if (download) download.disabled = true;
      return;
    }
    const token = ++latest;
    const params = query();
    submit.disabled = true;
    if (download) download.disabled = true;
    detail.querySelector('dialog')?.close();
    content.setAttribute('aria-busy', 'true');
    clear(status).append(notice('info', '노방 찾기와 주관 구간을 조회하는 중입니다.'));
    try {
      const data = await ctx.api.get(`${BASE}/data/summary?${params}`);
      if (token !== latest || !ctx.container.isConnected) return;
      labels = { ...labels, ...data.jobLabels };
      const choices = Array.from(new Set([...data.jobCodes, '__unclassified__', ...(job.value ? [job.value] : [])]));
      const chosen = job.value;
      job.replaceChildren(...select([['', '전체 직업구분'], ...choices.map((code) => [code, jobLabel(code)])], chosen).children);
      job.value = chosen;
      ctx.viewState?.set('finding.job-options', choices.map(code => ({ value: code, label: jobLabel(code) })));
      render(data, params);
      lastQuery = params;
      clear(status);
    } catch (error) {
      if (token === latest) clear(status).append(notice('error', errorMessage(error)),
        ...(lastQuery ? [h('p', { class: 'muted', text: '아래에는 이전 조회 결과가 표시됩니다.' })] : []));
    } finally {
      if (token === latest) {
        submit.disabled = false;
        content.removeAttribute('aria-busy');
        if (download) download.disabled = lastQuery !== params;
      }
    }
  }

  function showLeader(leader, trigger) {
    const dialog = h('dialog', { class: 'panel detail-dialog', 'aria-labelledby': 'finding-leader-heading', onclose: () => {
      dialog.remove();
      trigger?.focus({ preventScroll: true });
    } },
    h('header', {}, h('h3', { id: 'finding-leader-heading', text: `${leader.name} 주관 구간` }), button('닫기', () => dialog.close())),
    h('div', {},
      h('p', { text: `${jobLabel(leader.jobCode)} · 순주관시간 ${number(leader.minutes)}분 · 찾기 ${count(leader.linked)}` }),
      leader.missingTime ? h('p', { class: 'muted', text: `구간 시각이 없는 활동 ${count(leader.missingTime)}` }) : null,
      leader.uncertainSessions ? h('p', { class: 'muted', text: `같은 주관자의 여러 구간과 겹친 ${leader.uncertainSessions}건은 주관자 합계에 한 번 반영했습니다.` }) : null,
      reportGrid('주관 시간과 연결 찾기', [col('district', '구역'), col('start', '시작'), col('end', '종료'),
        col('minutes', '주관시간(분)'), col('linked', '연결 찾기')], leader.sessions, '시작과 종료 시각이 기록된 구간이 없습니다.')));
    clear(detail).append(dialog);
    dialog.showModal();
  }

  function render(data, params) {
    const groups = new Map();
    for (const leader of data.leaders) {
      const count = leader.sessions.length;
      if (count) groups.set(count, [...(groups.get(count) || []), leader]);
    }
    const top = Array.from(groups).sort(([a], [b]) => b - a).slice(0, 3);
    const unlinked = Number.isFinite(data.total) && Number.isFinite(data.linked) ? data.total - data.linked : null;
    const jobFiltered = Boolean(params.get('job'));
    const totals = [
      ['기간 내 노방 찾기', count(data.total), null, 'target'],
      ['주관 구간 연결', count(data.linked), `전체 찾기 대비 ${percent(data.linked, data.total)}`, 'flow'],
      [jobFiltered ? '선택 직업의 연결' : '주관자', jobFiltered ? count(data.selectedLinked) : `${number(data.leaders.length)}명`, null, 'people'],
      ['주관 구간 미연결', count(unlinked), `전체 찾기 대비 ${percent(unlinked, data.total)}`, 'activity'],
    ];
    const reasons = [
      ['시각 미입력', data.gaps.missingTime], ['구역 미입력', data.gaps.missingDistrict],
      ['주관 구간 없음', data.gaps.noSession], ['여러 주관자와 겹침', data.gaps.ambiguous],
    ];
    const max = Math.max(1, ...data.hours.map((row) => row.total));
    const leaderButton = (leader) => h('button', { type: 'button', class: 'report-group-link', text: leader.name,
      onclick: (event) => showLeader(leader, event.currentTarget) });
    const ranking = panel('기간 내 주관 횟수 상위', top.length ? h('ol', { class: 'detail-leader-rank' },
      top.map(([count, leaders], index) => h('li', {},
        h('h4', {}, `${index + 1}위`, h('span', { text: `${number(count)}회` })),
        h('ul', {}, leaders.map(leader => h('li', {}, leaderButton(leader)))))))
      : h('p', { class: 'muted', text: '선택 조건에 시간이 입력된 주관 기록이 없습니다.' }));
    const leadersView = () => [
      panel('주관자별 찾기', h('div', {},
        h('p', { class: 'muted', text: '시간당 찾기는 연결 건수를 중복을 합친 순주관시간으로 나눕니다.' }),
        reportGrid('주관자별 찾기', [
      { label: '주관자', render: leaderButton },
      { label: '직업구분', render: (leader) => jobLabel(leader.jobCode) },
      col('linked', '주관 시간대 찾기'),
      { label: '주요 주관 시간대', render: (leader) => leader.peakHours.map(hourLabel).join(', ') || '—' },
      col('minutes', '순주관시간(분)'), { label: '시간당 찾기', render: (leader) => leader.efficiency == null ? '—' : number(leader.efficiency) },
    ], data.leaders, '선택 조건에 해당하는 주관 기록이 없습니다.'))),
    ];
    const venueView = () => {
      const scores = data.venueScores;
      return panel('주관자·장소별 회차 점수', h('div', {}, reportCards([
        ['선택 직업 연결', count(scores.assigned)], ['다른 직업 연결', count(scores.outsideJob)],
        ['회차 후보 중복', count(scores.ambiguous)], ['연결 근거 부족', count(scores.unmatched)],
      ], '회차별 연결 집계'), h('p', { class: 'muted', text: '인도자의 참석 시간과 주관 시간이 겹치는 회차에 찾기 1건당 1점을 줍니다. 주관자·장소 확인이 필요한 회차 ' +
        number(scores.unclearSessions) + '개 · 시간 미입력 주관 기록 ' + count(scores.untimedLeaders) }),
      reportGrid('주관자·장소별 회차 점수', [col('rank', '순위'), col('name', '주관자'), { label: '직업구분', render: r => jobLabel(r.jobCode) },
        col('place', '주관 장소'), col('sessions', '회차'), col('findings', '연결 찾기(점)'), { label: '회차당 찾기', render: r => number(r.perSession) }],
      scores.rows, '선택한 조건에 주관자와 장소가 확인된 회차가 없습니다.')));
    };
    const hoursView = () => {
      const listing = h('div');
      const toggle = h('input', { type: 'checkbox', checked: includeEmptyHours });
      const update = () => {
        includeEmptyHours = toggle.checked;
        rememberDisplay();
        clear(listing).append(reportGrid('시간대별 찾기', [
          { label: '시간대', render: (row) => hourLabel(row.hour) }, col('total', '찾기'), col('linked', jobFiltered ? '선택 직업 연결' : '주관 연결'),
          col('workers', '활동자'), col('workerDays', '연인원'), col('minutes', '순인분'), col('covered', '활동 시간 내 찾기'),
          { label: '건/인시간', render: row => number(row.minutes ? row.covered * 60 / row.minutes : null) },
          { label: '찾기 분포', render: (row) => h('meter', { min: 0, max, value: row.total, 'aria-hidden': 'true' }) },
        ], includeEmptyHours ? data.hours : data.hours.filter((row) => row.total > 0 || row.workers > 0), '시각이 입력된 활동·찾기가 없습니다.'));
      };
      toggle.addEventListener('change', update);
      update();
      return [
        panel('시간대별 찾기', h('div', {}, h('p', { class: 'muted', text: `시각 미입력 ${count(data.gaps.missingTime)}은 시간대 표에서 빠집니다.` }),
          findingChart(data.hours, '시간대별 활동자 수와 찾기 건수', true), h('label', { class: 'detail-toggle' }, toggle, '기록 없는 시간대 포함'), listing)),
        panel('일자별 찾기', h('div', {}, findingChart(data.days, '일자별 찾기 건수'),
          h('details', { class: 'detail-fold' }, h('summary', { text: '일자별 수치' }), reportGrid('일자별 찾기', [
          col('date', '날짜'), col('total', '찾기'), col('missingTime', '시각 미입력'),
        ], data.days, '선택한 기간에 찾기 기록이 없습니다.')))),
      ];
    };
    const gapsView = () => panel('미연결 사유', h('div', {}, h('p', { class: 'muted', text: '비중은 주관 구간 미연결 건수를 기준으로 계산합니다.' }),
      reportGrid('미연결 사유', [col('label', '항목'), { label: '건수', render: (row) => count(row.total) },
        { label: '미연결 내 비중', render: (row) => percent(row.total, unlinked) }],
      reasons.map(([label, total]) => ({ label, total })))));
    const views = [['주관자', leadersView], ['회차·장소 점수', venueView], ['시간대·일자', hoursView], ['미연결 사유', gapsView]];
    const body = h('div');
    const tabs = views.map(([label], index) => button(label, () => show(index)));
    function show(index) {
      active = index;
      rememberDisplay();
      tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
      clear(body).append(h('div', { class: 'detail-view-stack' }, views[index][1]()));
    }
    show(active);
    const applied = data.filters || {};
    const period = applied.from || applied.to ? [applied.from || '처음', applied.to || '최근'].join(' ~ ') : '전체 기간';
    const scope = districts.find((row) => row.regionCode === params.get('regionCode') && row.districtCode === params.get('districtCode'));
    clear(content).append(styleStatusTabs(h('div', { role: 'group', 'aria-label': '찾기 통계 보기' }, tabs)),
    h('div', { class: 'detail-scope' },
      h('strong', { text: period }), h('span', { text: `${scope?.name || '전체 구역'} · ${jobFiltered ? jobLabel(params.get('job')) : '전체 직업구분'}` })),
    ranking, reportCards(totals, '노방 찾기와 주관 구간 요약'),
    body);
  }

  function preset(kind) {
    [from.value, to.value] = calendarPeriod(kind, calendar.weekStart);
    dateBounds();
    for(const control of [from,to])control.dispatchEvent(new Event('input',{bubbles:true}));
    void load();
  }

  const download = ctx.permissions?.export ? button('통계 엑셀', async () => {
    try { await ctx.api.download(`${BASE}/export/summary.xlsx?${lastQuery}`, '찾기·주관자 통계.xlsx'); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  }) : null;
  for (const control of [from, to, district, job]) control.addEventListener('change', () => { void load(); });
  ctx.container.append(h('form', { class: 'panel detail-filters finding-filters', 'aria-label': '찾기 통계 조회 조건', onsubmit: (event) => {
    event.preventDefault(); void load();
  } }, h('div', { class: 'detail-date-fields' }, field('찾은 날짜 시작', from), field('찾은 날짜 종료', to)),
  h('div', { class: 'detail-select-fields' }, field('구역', district), field('주관자 직업구분', job)),
  h('div', { class: 'detail-presets', role: 'group', 'aria-label': '빠른 기간 선택' },
    ...weekNavigation(from, to, calendar, () => { dateBounds(); void load(); }),
    button('금주', () => preset('week')), button('금월', () => preset('month')), button('어제', () => preset('yesterday')), button('오늘', () => preset('today')), button('전체', () => preset('all')),
    button('조건 초기화', () => {
      [from.value, to.value] = calendarPeriod('week', calendar.weekStart, today());district.value = job.value = '';
      includeEmptyHours = false;rememberDisplay();dateBounds();remembered?.capture();void load();
    })),
  h('div', { class: 'detail-actions' }, submit, reportExport(ctx, download, '통계 엑셀'))), status, detail, content);
  await load();
}
