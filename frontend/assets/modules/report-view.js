import { field, h, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { prepareReportGrid } from './report-grid.js';

export const reportNumber = (value) => value == null || (typeof value === 'number' && !Number.isFinite(value))
  ? '—' : value.toLocaleString('ko-KR');

export function reportScopeFromQuery(query) {
  const rawDate = query?.get('date') || '';
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(rawDate + 'T00:00:00Z') : null;
  const date = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === rawDate ? rawDate : '';
  const code = (name) => {
    const value = query?.get(name) || '';
    return /^[\p{L}\p{N}_.:@-]{1,64}$/u.test(value) ? value : '';
  };
  const regionCode = code('regionCode');
  return { date, regionCode, districtCode: regionCode ? code('districtCode') : '' };
}

export function useReportLayout(element) {
  if (!document.querySelector('link[href="/assets/css/reports-view.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/reports-view.css' }));
  }
  element.classList.add('report-view');
}

export function calendarPeriod(kind, weekStart = 0, day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)) {
  if (kind === 'all') return ['', ''];
  const start = new Date(day + 'T00:00:00Z');
  if (kind === 'today' || kind === 'yesterday') {
    if (kind === 'yesterday') start.setUTCDate(start.getUTCDate() - 1);
    const date = start.toISOString().slice(0, 10);
    return [date, date];
  }
  if (kind === 'lastWeek') start.setUTCDate(start.getUTCDate() - 7);
  const end = new Date(start);
  if (kind === 'month') {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  } else {
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - weekStart + 7) % 7);
    end.setTime(start.getTime());
    end.setUTCDate(end.getUTCDate() + 6);
  }
  return [start, end].map(date => date.toISOString().slice(0, 10));
}

export function queryPeriodDefaults(calendar = {}, kind = 'week') {
  const [from,to] = calendarPeriod(kind,calendar.weekStart,calendar.today);
  return {from,to};
}

// Adopt the new default once, preserving other saved filters and subsequent explicit period choices.
export function seedQueryPeriod(ctx,key,{from,to},calendar = {},kind = 'week') {
  const range = queryPeriodDefaults(calendar,kind);
  from.value = from.defaultValue = range.from;
  to.value = to.defaultValue = range.to;
  const marker = key+'.period-default-v2';
  if(ctx.viewState && !ctx.viewState.get(marker,false)) {
    ctx.viewState.set(key,{...(ctx.viewState.get(key,{})||{}),...range});
    ctx.viewState.set(marker,true);
  }
  return range;
}

// A quick preset chooses a period relative to today; navigation moves from the selected week.
export function adjacentWeek(from, to, direction, weekStart = 0, today) {
  const [first] = calendarPeriod('week', weekStart, from || to || today);
  const start = new Date(first + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() + direction * 7);
  return calendarPeriod('week', weekStart, start.toISOString().slice(0, 10));
}

export function weekNavigation(from, to, options = {}, changed = () => from.form.requestSubmit()) {
  const directions = [[-1, '이전 주'], [1, '다음 주']];
  const buttons = directions.map(([direction, label]) => h('button', {
    type: 'button', class: 'btn small', text: label, 'data-week-offset': direction,
    onclick: () => {
      const range = adjacentWeek(from.value, to.value, direction, options.weekStart, options.today);
      if (options.maxDate && range[0] > options.maxDate) return;
      [from.value, to.value] = range;
      if (options.maxDate && to.value > options.maxDate) to.value = options.maxDate;
      for (const input of [from, to]) input.dispatchEvent(new Event('input', { bubbles: true }));
      changed();
    },
  }));
  if (options.maxDate) {
    const update = () => buttons.forEach((button, index) => {
      const [start] = adjacentWeek(from.value, to.value, directions[index][0], options.weekStart, options.today);
      button.disabled = start > options.maxDate;
    });
    from.addEventListener('input', update);
    to.addEventListener('input', update);
    update();
  }
  return buttons;
}

export function reportPeriod(from, to, options = {}) {
  const update = () => {
    from.max = to.value;
    to.min = from.value;
  };
  const preset = (label, kind) => h('button', { type: 'button', class: 'btn small', text: label, onclick: () => {
    [from.value, to.value] = calendarPeriod(kind, options.weekStart, options.today);
    update();
    from.dispatchEvent(new Event('input', { bubbles: true }));
    to.dispatchEvent(new Event('input', { bubbles: true }));
    from.form.requestSubmit();
  } });
  from.addEventListener('input', update);
  to.addEventListener('input', update);
  update();
  return h('fieldset', { class: 'report-period' }, h('legend', { text: '조회 기간' }),
    h('div', { class: 'report-date-pair' }, field('시작일', from), field('종료일', to)),
    h('div', { class: 'report-presets', 'aria-label': '빠른 기간 선택' },
      ...weekNavigation(from, to, options), preset('금주', 'week'), preset('금월', 'month'),
      preset('오늘', 'today'), preset('어제', 'yesterday'), options.all ? preset('전체', 'all') : null));
}

export function reportCards(values, label) {
  return h('section', { class: 'report-cards', 'aria-label': label },
    values.map(([title, value, detail, glyph]) => h('article', { class: 'report-card' },
      h('h3', { text: title }, glyph ? icon(glyph) : null), h('strong', { text: value }),
      detail ? h('small', { text: detail }) : null)));
}

export function reportExport(ctx, button, label) {
  if (!ctx.permissions?.export) return null;
  button.replaceChildren(icon('download'), label);
  if (!ctx.pageActions) return button;
  ctx.pageActions.replaceChildren(button);
  return null;
}

export function reportTable(title, columns, rows, empty, description) {
  return h('section', { class: 'report-block' },
    h('h3', { text: title }), description ? h('p', { class: 'muted', text: description }) : null,
    reportGrid(title, columns, rows, empty));
}

export function reportGrid(title, columns, rows, empty) {
  const scroll = table(columns, rows, empty);
  scroll.setAttribute('aria-label', title);
  scroll.setAttribute('role', 'region');
  scroll.tabIndex = 0;
  prepareReportGrid(scroll, title, columns);
  if (columns.length < 6 || !rows.length) return scroll;
  return h('div', { class: 'report-wide-grid' },
    h('p', { class: 'muted report-scroll-hint', text: '표를 옆으로 밀어 나머지 열 보기' }), scroll);
}
