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

export function reportPeriod(from, to, options = {}) {
  const update = () => {
    from.max = to.value;
    to.min = from.value;
  };
  const preset = (label, kind) => h('button', { type: 'button', class: 'btn small', text: label, onclick: () => {
    [from.value, to.value] = calendarPeriod(kind, options.weekStart);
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
      preset('지난주', 'lastWeek'), preset('금주', 'week'), preset('금월', 'month'), options.all ? preset('전체', 'all') : null));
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
