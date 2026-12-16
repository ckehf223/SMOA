import { preserveScrollPosition } from '../js/scroll-position.js';
import { errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';

const API = '/api/programs/dailyEvangelism/data/text-report';
let previewSequence = 0;

/** Region-wide text reports keep their own date and region, independent of the district editor. */
export function regionalReportText(ctx, { date, regionCode, districts = [] }) {
  const regions = [...new Map(districts.filter(row => row.regionCode)
    .map(row => [row.regionCode, row.regionName || row.regionCode])).entries()];
  const selectedRegion = regions.some(([code]) => code === regionCode) ? regionCode : regions[0]?.[0] || '';
  const day = h('input', { type: 'date', name: 'textReportDate', value: date, required: true });
  const region = select(regions.length ? regions : [['', '조회할 수 있는 지역이 없습니다.']], selectedRegion,
    { name: 'textReportRegion', required: true });
  const query = h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '텍스트 조회');
  const status = h('div', { class: 'daily-regional-text-status' });
  const period = h('p', { class: 'muted daily-regional-text-period' });
  const section = h('section', { id: 'daily-regional-text', class: 'panel daily-report-section daily-regional-text' });
  const sequence = ++previewSequence;
  let active = 0;
  let request = 0;
  let loading = false;
  let loadedQuery = '';

  const currentQuery = () => new URLSearchParams({ date: day.value, regionCode: region.value }).toString();
  const previews = [['daily', '일일 보고', 'dailyText', 14], ['weekly', '주간 활동자', 'weeklyText', 20]]
    .map(([key, label, property, rows], index) => {
      const id = `daily-regional-text-${sequence}-${key}`;
      const text = h('textarea', { readonly: true, rows, spellcheck: false, wrap: 'soft', value: '',
        class: 'daily-regional-text-preview', 'aria-label': label + ' 텍스트' });
      const feedback = h('p', { class: 'muted daily-regional-text-copy-status', role: 'status', 'aria-live': 'polite' });
      const copy = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: async () => {
        if (!text.value || loading || currentQuery() !== loadedQuery) return;
        copy.disabled = true;
        feedback.textContent = '';
        try {
          if (!navigator.clipboard?.writeText) throw new Error('CLIPBOARD_UNAVAILABLE');
          await navigator.clipboard.writeText(text.value);
          feedback.textContent = label + ' 텍스트를 복사했습니다.';
          ctx.toast?.(label + ' 텍스트를 복사했습니다.', 'ok');
        } catch {
          text.focus({ preventScroll: true });
          text.select();
          text.setSelectionRange(0, text.value.length);
          feedback.textContent = '텍스트를 선택했습니다. 복사 키 또는 휴대폰의 복사 기능을 사용해 주세요.';
        } finally {
          copy.disabled = loading || !text.value || currentQuery() !== loadedQuery;
        }
      } }, icon('file'), label + ' 복사');
      const pane = h('div', { id, class: 'daily-regional-text-pane', role: 'tabpanel',
        'aria-labelledby': id + '-tab', hidden: index !== active },
      h('div', { class: 'daily-regional-text-preview-head' }, h('h4', { text: label }), copy), text, feedback);
      return { id, label, property, text, copy, pane, feedback };
    });

  const tabs = previews.map(({ id, label }, index) => h('button', { type: 'button', id: id + '-tab',
    role: 'tab', 'aria-controls': id, 'aria-selected': String(index === active), tabindex: index === active ? 0 : -1,
    class: 'btn', text: label, onclick: () => selectPreview(index), onkeydown: event => {
      const next = { ArrowLeft: (index + 1) % 2, ArrowRight: (index + 1) % 2, Home: 0, End: 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectPreview(next, true);
    } }));

  function selectPreview(index, focus = false) {
    active = index;
    previews.forEach(({ pane }, i) => {
      pane.hidden = i !== active;
      tabs[i].setAttribute('aria-selected', String(i === active));
      tabs[i].tabIndex = i === active ? 0 : -1;
    });
    if (focus) tabs[index].focus();
  }

  function clearPreviews() {
    loadedQuery = '';
    period.textContent = '';
    previews.forEach(({ text, copy, feedback }) => {
      text.value = '';
      copy.disabled = true;
      feedback.textContent = '';
    });
  }

  function load(...args) { return preserveScrollPosition(section, () => loadData(...args)); }
  async function loadData() {
    if (loading || !region.value || !day.value) return;
    const version = ++request;
    const params = currentQuery();
    loading = true;
    clearPreviews();
    query.disabled = day.disabled = region.disabled = true;
    section.setAttribute('aria-busy', 'true');
    status.replaceChildren(notice('info', '지역 전체의 보고 텍스트를 조회하는 중입니다.'));
    try {
      const report = await ctx.api.get(API + '?' + params);
      if (request !== version || !section.isConnected) return;
      loadedQuery = params;
      previews.forEach(({ property, text }) => { text.value = report[property] || ''; });
      period.textContent = `${report.regionName || region.selectedOptions[0]?.textContent || region.value} · ${report.date}`
        + ` · 주간 ${report.weekFrom} ~ ${report.weekTo} (토~금)`;
      status.replaceChildren();
      if (!previews.some(({ text }) => text.value)) status.append(notice('info', '조회된 보고 텍스트가 없습니다.'));
    } catch (error) {
      if (request !== version || !section.isConnected) return;
      status.replaceChildren(notice('error', errorMessage(error)));
    } finally {
      if (request === version) {
        loading = false;
        query.disabled = !regions.length;
        day.disabled = false;
        region.disabled = !regions.length;
        section.setAttribute('aria-busy', 'false');
        previews.forEach(({ text, copy }) => { copy.disabled = !text.value || currentQuery() !== loadedQuery; });
      }
    }
  }

  const form = h('form', { class: 'daily-regional-text-filters', 'aria-label': '지역 보고 텍스트 조회 조건',
    onsubmit: event => { event.preventDefault(); void load(); }, oninput: () => {
      if (currentQuery() === loadedQuery) return;
      clearPreviews();
      status.replaceChildren(notice('info', '조회 조건이 바뀌었습니다. 텍스트 조회를 눌러 주세요.'));
    } }, field('지역', region), field('보고 일자', day), query);
  section.append(h('div', { class: 'daily-report-heading' }, h('h3', { text: '지역 보고 텍스트', tabindex: '-1' })),
    h('p', { class: 'muted daily-regional-text-help', text: '지역 전체의 일일 보고와 주간 활동자 명단을 복사합니다. 저장된 활동을 기준으로 활동 상태 1~3을 활동자로 집계합니다.' }),
    form, status, period,
    h('div', { class: 'daily-regional-text-tabs', role: 'tablist', 'aria-label': '지역 보고 텍스트 종류' }, tabs),
    h('p', { class: 'muted daily-regional-text-help', text: '주간은 선택한 날짜가 포함된 토요일~금요일입니다. 한 주에 여러 번 기록된 구성원은 적극적·전도비후원·소극적·미활동 순으로 한 번 집계합니다.' }),
    ...previews.map(({ pane }) => pane));
  if (!regions.length) {
    query.disabled = region.disabled = true;
    status.append(notice('info', '조회할 수 있는 지역이 없습니다.'));
  } else void load();
  return section;
}
