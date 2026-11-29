import { h } from './ui.js';

const dayMs = 86_400_000;
const pad = (number) => String(number).padStart(2, '0');
const ymd = (year, month, day) => String(year).padStart(4, '0') + '-' + pad(month) + '-' + pad(day);
const asDate = (value) => new Date(value + 'T00:00:00Z');
const asIso = (date) => date.toISOString().slice(0, 10);
const todayInSeoul = () => asIso(new Date(Date.now() + 9 * 3_600_000));
const formatError = '실제 날짜를 연도, 월, 일 순서로 입력해 주세요.';

export function normalizeDay(raw) {
  let value = String(raw).trim();
  if (/^\d{8}$/.test(value)) value = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6);
  const parts = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(value);
  if (!parts || Number(parts[1]) < 1) return '';
  const iso = ymd(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  const date = asDate(iso);
  return Number.isFinite(date.getTime()) && asIso(date) === iso ? iso : '';
}

export function normalizeMonth(raw) {
  const match = /^(\d{4})[-./]?(\d{1,2})$/.exec(String(raw).trim());
  return match ? normalizeDay(match[1] + '-' + match[2] + '-01').slice(0, 7) : '';
}

export function shiftDay(value, days) {
  const date = new Date(asDate(value).getTime() + days * dayMs);
  return date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 ? asIso(date) : '';
}

export function shiftMonth(value, months) {
  const date = asDate(value);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return '';
  const end = new Date(date);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  return asIso(date);
}

const entries = new WeakMap();
let active = null;
const makeButton = (text, attrs) => h('button', { type: 'button', text, ...attrs });
const inRange = (source, day) => day && (!source.min || day >= source.min) && (!source.max || day <= source.max);
const clampDay = (source, day) => day < source.min ? source.min : source.max && day > source.max ? source.max : day;

function closeCalendar(restoreFocus = false) {
  if (!active) return;
  const { panel, entry } = active;
  active = null;
  panel.remove();
  entry.trigger.setAttribute('aria-expanded', 'false');
  entry.trigger.removeAttribute('aria-controls');
  if (restoreFocus && entry.source.isConnected) entry.edit.focus({ preventScroll: true });
}

function positionCalendar(state) {
  const { panel, entry } = state;
  const rect = entry.wrapper.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  const left = Math.max(8, Math.min(rect.left, width - panel.offsetWidth - 8));
  const below = rect.bottom + 6;
  const top = below + panel.offsetHeight + 8 <= height ? below : Math.max(8, rect.top - panel.offsetHeight - 6);
  panel.style.left = Math.round(left) + 'px';
  panel.style.top = Math.round(top) + 'px';
}

function commitDay(entry, value) {
  if (entry.source.matches(':disabled') || entry.source.readOnly) return closeCalendar();
  if (value ? !inRange(entry.source, value) : entry.source.required) return;
  entry.source.value = value;
  closeCalendar(true);
  for (const name of ['input', 'change']) entry.source.dispatchEvent(new Event(name, { bubbles: true }));
}

function renderMonths(state, focusPart) {
  const { entry, cursor, panel } = state;
  const source = entry.source;
  const year = Number(cursor.slice(0, 4));
  const today = todayInSeoul().slice(0, 7);
  const minYear = Number(source.min.slice(0, 4)) || 1;
  const maxYear = Number(source.max.slice(0, 4)) || 9999;
  const changeYear = (next) => {
    if (!Number.isInteger(next) || next < minYear || next > maxYear) return;
    state.cursor = clampDay(source, String(next).padStart(4, '0') + cursor.slice(4));
    renderCalendar(state, 'year');
  };
  const yearInput = h('input', { type: 'number', min: minYear, max: maxYear, value: year, 'data-part': 'year', 'aria-label': '연도' });
  yearInput.addEventListener('change', () => changeYear(Number(yearInput.value)));
  const grid = h('div', { class: 'smoa-calendar-months', role: 'group', 'aria-label': year + '년 월 선택' });
  for (let month = 1; month <= 12; month++) {
    const value = ymd(year, month, 1).slice(0, 7);
    grid.append(makeButton(month + '월', { 'data-month': value, 'aria-label': year + '년 ' + month + '월', 'aria-pressed': String(source.value === value),
      disabled: !inRange(source, value), tabindex: cursor === value ? 0 : -1, onclick: () => commitDay(entry, value) }));
  }
  grid.addEventListener('keydown', (event) => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3, PageUp: -12, PageDown: 12 };
    if (!Object.hasOwn(offsets, event.key)) return;
    event.preventDefault();
    const value = shiftMonth(cursor + '-01', offsets[event.key]).slice(0, 7);
    if (value) { state.cursor = clampDay(source, value); renderCalendar(state); }
  });
  panel.replaceChildren(h('div', { class: 'smoa-calendar-heading month' },
    makeButton('‹', { class: 'smoa-calendar-arrow', 'aria-label': '이전 연도', disabled: year <= minYear, onclick: () => changeYear(year - 1) }),
    yearInput, makeButton('›', { class: 'smoa-calendar-arrow', 'aria-label': '다음 연도', disabled: year >= maxYear, onclick: () => changeYear(year + 1) })), grid,
    h('div', { class: 'smoa-calendar-footer' }, makeButton('이번 달', { class: 'btn small', disabled: !inRange(source, today), onclick: () => commitDay(entry, today) }),
      !source.required && makeButton('비우기', { class: 'btn ghost small', onclick: () => commitDay(entry, '') })));
  positionCalendar(state);
  (focusPart === 'year' ? yearInput : grid.querySelector('[tabindex="0"]'))?.focus({ preventScroll: true });
}

function renderCalendar(state, focusPart = 'day') {
  if (state.entry.source.type === 'month') return renderMonths(state, focusPart);
  const { panel, entry, cursor } = state;
  const source = entry.source;
  const day = asDate(cursor);
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth();
  const start = asDate(ymd(year, month + 1, 1));
  const offset = start.getUTCDay();
  const today = todayInSeoul();
  function visit(value, focus) {
    if (!value) return;
    state.cursor = clampDay(source, value);
    renderCalendar(state, focus);
  }
  const monthButton = (direction, part, glyph, label) => {
    const target = shiftMonth(cursor, direction);
    const bounded = target && clampDay(source, target);
    return makeButton(glyph, { class: 'smoa-calendar-arrow', 'data-part': part, 'aria-label': label,
      disabled: !bounded || bounded.slice(0, 7) === cursor.slice(0, 7), onclick: () => visit(target, part) });
  };
  const yearInput = h('input', { type: 'number', min: source.min.slice(0, 4) || 1, max: source.max.slice(0, 4) || 9999,
    value: year, 'aria-label': '연도', 'data-part': 'year' });
  const monthSelect = h('select', { 'aria-label': '월', 'data-part': 'month' });
  for (let m = 1; m <= 12; m++) {
    const prefix = ymd(year, m, 1).slice(0, 7);
    monthSelect.append(h('option', { value: m, text: m + '월', selected: m === month + 1,
      disabled: (source.min && prefix < source.min.slice(0, 7)) || (source.max && prefix > source.max.slice(0, 7)) }));
  }
  yearInput.addEventListener('change', () => {
    if (yearInput.value && yearInput.validity.valid) visit(shiftMonth(cursor, (Number(yearInput.value) - year) * 12), 'year');
    else yearInput.value = year;
  });
  yearInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); yearInput.dispatchEvent(new Event('change')); }
  });
  monthSelect.addEventListener('change', () => visit(shiftMonth(cursor, Number(monthSelect.value) - month - 1), 'month'));
  const header = h('div', { class: 'smoa-calendar-heading' },
    monthButton(-1, 'prev', '‹', '이전 달'), yearInput, monthSelect, monthButton(1, 'next', '›', '다음 달'));
  const weekdays = h('div', { class: 'smoa-calendar-week', 'aria-hidden': 'true' },
    [...'일월화수목금토'].map((name) => h('span', { text: name })));
  const grid = h('div', { role: 'grid', 'aria-label': year + '년 ' + (month + 1) + '월' });
  for (let row = 0; row < 6; row++) {
    const week = h('div', { class: 'smoa-calendar-week', role: 'row' });
    for (let col = 0; col < 7; col++) {
      const cell = new Date(start.getTime() + (row * 7 + col - offset) * dayMs);
      const iso = cell.getUTCFullYear() >= 1 && cell.getUTCFullYear() <= 9999 ? asIso(cell) : '';
      if (!iso) { week.append(h('span', { role: 'gridcell' })); continue; }
      week.append(makeButton(cell.getUTCDate(), {
        role: 'gridcell', class: cell.getUTCMonth() === month ? '' : 'outside', 'data-day': iso,
        'aria-label': iso + ' ' + '일월화수목금토'[col] + '요일', 'aria-selected': String(iso === source.value),
        'aria-current': iso === today ? 'date' : undefined, tabindex: iso === cursor ? 0 : -1,
        disabled: !inRange(source, iso), onclick: () => commitDay(entry, iso)
      }));
    }
    grid.append(week);
  }
  grid.addEventListener('keydown', (event) => {
    const date = event.target.dataset.day;
    if (!date) return;
    const weekday = asDate(date).getUTCDay();
    const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    if (Object.hasOwn(days, event.key)) { event.preventDefault(); visit(shiftDay(date, days[event.key]), 'day'); }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      visit(shiftMonth(date, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)), 'day');
    }
  });
  const footer = h('div', { class: 'smoa-calendar-footer' },
    makeButton('오늘', { class: 'btn small', disabled: !inRange(source, today), onclick: () => commitDay(entry, today) }),
    !source.required && makeButton('비우기', { class: 'btn ghost small', onclick: () => commitDay(entry, '') }));
  panel.replaceChildren(header, weekdays, grid, footer);
  positionCalendar(state);
  const target = focusPart === 'day' ? '[data-day="' + cursor + '"]' : '[data-part="' + focusPart + '"]:not(:disabled)';
  (panel.querySelector(target) || panel.querySelector('[role="gridcell"][tabindex="0"]'))?.focus({ preventScroll: true });
}

function openCalendar(entry) {
  if (entry.source.matches(':disabled') || entry.source.readOnly) return;
  if (active?.entry === entry) return closeCalendar(true);
  closeCalendar();
  const panel = h('div', { id: 'smoa-date-popover', class: 'smoa-calendar', role: 'dialog', 'aria-label': entry.label + ' 날짜 선택' });
  if (typeof panel.showPopover === 'function') panel.setAttribute('popover', 'manual');
  (entry.source.closest('dialog[open]') || document.body).append(panel);
  panel.showPopover?.();
  entry.trigger.setAttribute('aria-expanded', 'true');
  entry.trigger.setAttribute('aria-controls', panel.id);
  const today = todayInSeoul();
  active = { entry, panel, cursor: clampDay(entry.source, entry.source.value || (entry.source.type === 'month' ? today.slice(0, 7) : today)) };
  renderCalendar(active);
}

function syncState(entry) {
  const { source, edit, wrapper, trigger } = entry;
  wrapper.hidden = source.hidden;
  edit.disabled = source.disabled;
  edit.readOnly = source.readOnly;
  edit.setAttribute('aria-required', String(source.required));
  edit.placeholder = source.type === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
  if (source.hasAttribute('aria-label')) {
    entry.label = source.getAttribute('aria-label');
    edit.setAttribute('aria-label', entry.label);
    trigger.setAttribute('aria-label', entry.label + ' 달력 열기');
  } else if (source.hasAttribute('aria-labelledby')) {
    const label = source.getAttribute('aria-labelledby').split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ').trim();
    if (label) { entry.label = label; trigger.setAttribute('aria-label', label + ' 달력 열기'); }
  }
  trigger.disabled = source.disabled || source.readOnly;
  if (active?.entry === entry && (source.matches(':disabled') || source.hidden || source.readOnly)) closeCalendar();
}

function enhance(source) {
  if (!source.isConnected) return;
  const previous = entries.get(source);
  if (previous) {
    if (source.parentNode !== previous.wrapper) { source.replaceWith(previous.wrapper); previous.wrapper.append(source); }
    return;
  }
  const caption = source.getAttribute('aria-labelledby');
  const label = source.getAttribute('aria-label') || caption?.split(/\s+/).map((id) => document.getElementById(id)?.textContent).join(' ').trim()
    || source.labels?.[0]?.textContent.trim() || '날짜';
  const edit = h('input', { type: 'text', class: 'smoa-date-text', value: source.value, autocomplete: 'off',
    placeholder: 'YYYY-MM-DD', inputmode: 'numeric', spellcheck: 'false', 'aria-label': !caption && label,
    'aria-labelledby': caption, 'aria-describedby': source.getAttribute('aria-describedby'), 'aria-keyshortcuts': 'Alt+ArrowDown' });
  const trigger = makeButton('', { class: 'smoa-date-trigger', 'aria-label': label + ' 달력 열기',
    'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  const wrapper = h('span', { class: 'smoa-date-control' }, edit, trigger);
  source.replaceWith(wrapper);
  wrapper.append(source);
  source.tabIndex = -1;
  source.setAttribute('aria-hidden', 'true');
  const entry = { source, wrapper, edit, trigger, label };
  entries.set(source, entry);
  syncState(entry);

  // Keep the named native field as the form and validation source, including direct assignments from period shortcuts.
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function displayValue() {
    edit.value = source.value;
    edit.setCustomValidity('');
    if (source.validationMessage === formatError) source.setCustomValidity('');
  }
  Object.defineProperty(source, 'value', { configurable: true, get: native.get,
    set(value) { native.set.call(source, value); displayValue(); } });
  let editing = false;
  function manual(event) {
    event.stopPropagation();
    if (source.disabled || source.readOnly) return;
    const parsed = source.type === 'month' ? normalizeMonth(edit.value) : normalizeDay(edit.value);
    const invalid = Boolean(edit.value.trim() && !parsed);
    native.set.call(source, parsed);
    edit.setCustomValidity(invalid ? formatError : '');
    if (!source.validity.customError || source.validationMessage === formatError) source.setCustomValidity(invalid ? formatError : '');
    if (event.type === 'change' && !invalid) edit.value = parsed;
    editing = true;
    try { source.dispatchEvent(new Event(event.type, { bubbles: true })); }
    finally { editing = false; }
  }
  for (const event of ['input', 'change']) source.addEventListener(event, () => { if (!editing) displayValue(); });
  edit.addEventListener('input', manual);
  edit.addEventListener('change', manual);
  edit.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowDown') { event.preventDefault(); openCalendar(entry); }
  });
  trigger.addEventListener('click', () => openCalendar(entry));
  source.addEventListener('focus', () => edit.focus({ preventScroll: true }));
  source.addEventListener('click', (event) => { event.preventDefault(); edit.focus(); });
  source.addEventListener('invalid', (event) => {
    event.preventDefault();
    if (edit.validity.customError) return;
    edit.setCustomValidity(source.validationMessage);
    edit.reportValidity();
    edit.setCustomValidity('');
  });
  return entry;
}

export function installDatePickers() {
  const selector = 'input[type="date"], input[type="month"]';
  function scan(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches(selector)) enhance(node);
    else node.querySelectorAll(selector).forEach(enhance);
  }
  scan(document.body);
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'childList') change.addedNodes.forEach(scan);
      else {
        const entry = entries.get(change.target);
        if (!entry) { if (change.attributeName === 'type' && change.target.matches(selector)) enhance(change.target); continue; }
        syncState(entry);
        if (change.attributeName === 'type' && active?.entry === entry) closeCalendar();
        if (change.attributeName === 'value' || change.attributeName === 'type') entry.edit.value = entry.source.value;
      }
    }
    if (active && !active.entry.source.isConnected) closeCalendar();
  }).observe(document.body, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['disabled', 'readonly', 'required', 'hidden', 'value', 'type', 'aria-label'] });
  document.addEventListener('reset', (event) => queueMicrotask(() => {
    for (const source of event.target.querySelectorAll(selector)) { if (entries.has(source)) source.value = source.value; }
  }));
  const outside = (target) => active && !active.panel.contains(target) && !active.entry.wrapper.contains(target);
  document.addEventListener('pointerdown', (event) => { if (outside(event.target)) closeCalendar(); }, true);
  document.addEventListener('focusin', (event) => { if (outside(event.target)) closeCalendar(); });
  document.addEventListener('keydown', (event) => {
    if (active && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeCalendar(true); }
  }, true);
  document.addEventListener('close', () => { if (active && !active.entry.source.closest('dialog')?.open) closeCalendar(); }, true);
  document.addEventListener('scroll', (event) => { if (active && !active.panel.contains(event.target)) closeCalendar(); }, true);
  window.addEventListener('resize', () => { if (active) positionCalendar(active); });
}
