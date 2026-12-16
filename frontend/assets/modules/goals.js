import { badge, confirmAction, errorMessage, field, h, select } from '../js/ui.js';
import { action, column, districtKey, districtSelect, editorActions, input, mountData, saveRow, section } from './business-ui.js';
import { icon } from '../js/icons.js';
import { calendarPeriod, reportPeriod } from './report-view.js';
import { preserveScrollPosition } from '../js/scroll-position.js';

const PERIODS = { week: '주간', month: '월간', custom: '직접 지정' };
const PERIOD_ENDPOINT = '/api/programs/goals/data/periods';
const ITEM_ENDPOINT = '/api/programs/goals/data/items';
const LIST_ENDPOINT = '/api/programs/goals/data/list';
const MIN_DATE = '1000-01-01';
const MAX_DATE = '9999-12-31';
const number = (value) => value == null ? '—' : Number(value).toLocaleString('ko-KR');
const stageName = (row) => row.stageName || row.stageId;
const districtName = (row) => [row.regionName, row.districtName].filter(Boolean).join(' / ') || (row.className ? '전체 구역' : '구역 미지정');
const className = (row) => row.classLabel || row.className;
const periodKey = (row) => JSON.stringify([row.regionCode || '', row.districtCode || '', row.className || '', row.from, row.to]);

function periodRows(data) {
  if (Array.isArray(data.periods)) return data.periods;
  const groups = new Map();
  for (const item of data.items) {
    const key = periodKey(item);
    if (!groups.has(key)) groups.set(key, { ...item, targets: {}, actuals: {} });
    const row = groups.get(key);
    row.targets[item.stageId] = item.target;
    row.actuals[item.stageId] = item.actual;
  }
  return [...groups.values()];
}

function goalTable(title, columns, rows, emptyText) {
  const block = section(title, columns, rows, emptyText);
  const scroll = block.querySelector('.table-wrap');
  scroll.classList.add('goal-results-grid');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', title + ' 표');
  return block;
}

function goalMatrix(stages, rows, canWrite, open, classMode = false) {
  const columns = [
    column('districtName', '구역 · 반', (row) => h('div', { class: 'activity-member' },
      h('strong', { text: districtName(row) }), row.className ? h('small', { class: 'muted', text: className(row) }) : null)),
    column('period', '기간', (row) => h('div', { class: 'goal-period-cell' },
      h('span', { text: row.from + ' — ' + row.to }), h('small', { class: 'muted', text: PERIODS[row.periodUnit] || row.periodUnit }))),
    ...stages.map(({ code, name }) => column(code, name, (row) => {
      const target = row.targets[code];
      if (target == null) return h('span', { class: 'muted', 'aria-label': '목표 미설정', text: '—' });
      return h('div', { class: 'goal-matrix-values' },
        h('strong', { 'aria-label': '목표 ' + number(target) + '건', text: number(target) + '건' }),
        row.actuals?.[code] == null ? null : h('small', { class: 'muted', text: '실적 ' + number(row.actuals[code]) + '건' }));
    })),
    ...(canWrite ? [column('actions', '관리', (row) => h('button', { class: 'btn small', type: 'button', text: '편집',
      'aria-label': [districtName(row), className(row), row.from, row.to, '기간 목표 편집'].filter(Boolean).join(' '), onclick: () => open(row) }))] : []),
  ];
  const matrix = goalTable(classMode ? '반별 기간 목표' : '구역별 기간 목표', columns, rows, '조회 조건에 등록된 목표가 없습니다.');
  matrix.classList.add('goal-matrix');
  const title = matrix.firstElementChild;
  const header = h('header', { class: 'goal-matrix-head' });
  title.before(header);
  header.append(h('div', {}, title, h('p', { class: 'muted', text: '주별·월별·직접 지정한 기간의 목표와 실적을 비교합니다.' })));
  if (canWrite) {
    const button = action(classMode ? '반 목표 입력' : '구역 목표 입력', () => open(null, classMode), 'primary');
    button.prepend(icon('plus'));
    header.append(button);
  }
  return matrix;
}

function previousWeekDate(date) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() - 7);
  return value.toISOString().slice(0, 10);
}

async function fetchPeriod(ctx, scope) {
  const query = new URLSearchParams(Object.entries(scope).filter(([, value]) => value));
  const data = await ctx.api.get(LIST_ENDPOINT + '?' + query);
  const matches = periodRows(data).filter((row) => periodKey(row) === periodKey(scope));
  if (matches.length > 1) throw new Error('같은 구역·반·기간에 등록된 목표가 여러 건입니다.');
  return matches[0] ?? null;
}

function goalEditor(ctx, data, filters, refresh, original, weekStart, classMode) {
  const initial = original || filters;
  const opener = document.activeElement;
  const dates = [initial.from || '', initial.to || ''];
  const hasDate = dates.some(Boolean);
  const [start, end] = hasDate ? dates : calendarPeriod('week', weekStart);
  const initialUnit = !hasDate ? 'week' : ['week', 'month'].find((unit) => {
    if (!start || !end) return false;
    const [periodFrom, periodTo] = calendarPeriod(unit, weekStart, start);
    return start === periodFrom && end === periodTo;
  }) || 'custom';
  const mode = select([['district', '구역별'], ['class', '반별']], original ? (original.className ? 'class' : 'district') : (classMode ? 'class' : 'district'),
    { name: 'targetMode', disabled: Boolean(original), autofocus: !original });
  const unit = select([['week', '주별'], ['month', '월별'], ['custom', '직접 지정']],
    original?.periodUnit || initialUnit, { name: 'periodUnit', disabled: Boolean(original) });
  const scopeKey = districtKey(initial);
  const districts = original && scopeKey && !data.districts.some((row) => districtKey(row) === scopeKey)
    ? [...data.districts, original] : data.districts;
  const district = districtSelect(districts, 'scope', scopeKey, '전체 구역');
  const districtLabel = district.options[0];
  const classSelect = select([['', '전체 반'], ...data.classes.filter(code => code !== '0B' || original?.className === code)
      .map((code) => [code, data.classOptions?.[code] || code])],
    initial.className || '', { name: 'className', disabled: Boolean(original) });
  const classField = field('반', classSelect);
  const from = input('from', start, { type: 'date', required: true, min: MIN_DATE, max: MAX_DATE, readOnly: Boolean(original) });
  const to = input('to', end, { type: 'date', required: true, min: MIN_DATE, max: MAX_DATE, readOnly: Boolean(original) || unit.value !== 'custom' });
  district.disabled = Boolean(original);
  const stageInputs = data.stages.map(({ code, name }, i) => {
    const control = input(code, original?.targets?.[code] ?? '', { type: 'number', min: 0, max: data.targetLimit, step: 1,
      placeholder: '—', inputmode: 'numeric', autocomplete: 'off', autofocus: Boolean(original) && i === 0 });
    return { code, control, label: field(name, control) };
  });
  const currentStatus = h('p', { class: 'muted goal-entry-status', role: 'status' });
  const copyStatus = h('p', { class: 'muted goal-entry-status', role: 'status' });
  const copy = action('전주 복사', () => void copyPrevious());
  const undo = action('복사 취소', () => {
    if (beforeCopy) setTargets(beforeCopy);
    clearCopy('복사 전 입력으로 되돌렸습니다.');
    refreshControls();
    copy.focus();
  }, 'ghost');
  undo.hidden = true;
  const retry = action('목표 다시 조회', () => void choosePeriod(), 'ghost');
  retry.hidden = true;
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '전체 단계 목표 저장' });
  const cancel = action('취소', () => dialog.close());
  const close = h('button', { class: 'btn ghost goal-dialog-close', type: 'button', 'aria-label': '닫기', text: '×',
    onclick: () => dialog.close() });
  const error = h('p', { class: 'goal-dialog-error', role: 'alert', tabindex: -1, hidden: true });
  let activeRow = original;
  let selected = null;
  let lookup = 0;
  let settled = Boolean(original);
  let copying = false;
  let saving = false;
  let baseTargets = {};
  let beforeCopy = null;

  function readScope() {
    const [regionCode, districtCode] = district.value ? JSON.parse(district.value) : [null, null];
    return { regionCode, districtCode, className: mode.value === 'class' ? classSelect.value : null, from: from.value, to: to.value };
  }

  const copyingToAll = (scope) => !original && (!scope.districtCode || mode.value === 'class' && !scope.className);

  function rawTargets() {
    return Object.fromEntries(stageInputs.map(({ code, control }) => [code, control.value]));
  }

  function setTargets(targets) {
    stageInputs.forEach(({ code, control }) => { control.value = targets?.[code] ?? ''; });
  }

  function validScope(scope) {
    return Boolean(scope.from >= MIN_DATE && scope.to <= MAX_DATE && scope.to
      && from.validity.valid && to.validity.valid && scope.from <= scope.to);
  }

  function clearCopy(message = '') {
    copyStatus.textContent = message;
    beforeCopy = null;
    undo.hidden = true;
  }

  function refreshControls() {
    const isClass = mode.value === 'class';
    districtLabel.textContent = '전체 구역';
    classField.hidden = !isClass;
    mode.disabled = Boolean(original) || saving;
    unit.disabled = Boolean(original) || saving;
    district.disabled = Boolean(original) || saving;
    classSelect.disabled = Boolean(original) || saving;
    from.readOnly = Boolean(original) || saving;
    to.readOnly = Boolean(original) || saving || unit.value !== 'custom';
    cancel.disabled = close.disabled = saving;
    const active = settled && validScope(readScope()) && !saving;
    stageInputs.forEach(({ control }) => { control.disabled = !active || copying; });
    copy.disabled = !active || copying || Boolean(beforeCopy);
    undo.disabled = !active || copying;
    submit.disabled = !active || copying;
  }

  async function choosePeriod(event) {
    if (saving) return;
    if (unit.value !== 'custom' && (event?.target === unit || event?.target === from) && from.value && from.validity.valid) {
      [from.value, to.value] = calendarPeriod(unit.value, weekStart, from.value);
    }
    const scope = readScope();
    if (settled && selected && periodKey(selected.scope) === periodKey(scope)) {
      selected.unit = unit.value;
      refreshControls();
      return;
    }
    const dirty = stageInputs.some(({ code, control }) => control.value !== (baseTargets[code] ?? ''));
    if (selected && periodKey(selected.scope) !== periodKey(scope) && dirty
        && !confirmAction('선택을 바꾸면 이 기간에 입력한 내용이 사라집니다. 계속하시겠습니까?')) {
      mode.value = selected.mode;
      unit.value = selected.unit;
      classSelect.value = selected.classValue;
      district.value = selected.districtValue;
      from.value = selected.scope.from;
      to.value = selected.scope.to;
      refreshControls();
      return;
    }
    selected = { scope, mode: mode.value, unit: unit.value, classValue: classSelect.value, districtValue: district.value };
    const request = ++lookup;
    error.hidden = true;
    activeRow = null;
    settled = false;
    copying = false;
    setTargets({});
    baseTargets = {};
    clearCopy();
    retry.hidden = true;
    refreshControls();
    if (!validScope(scope)) {
      currentStatus.textContent = '구역 또는 반과 유효한 시작일·종료일을 선택해 주세요.';
      return;
    }
    if (copyingToAll(scope)) {
      settled = true;
      currentStatus.textContent = '전주 복사를 누르면 구역·반별 지난주 목표를 이 기간에 각각 저장합니다.';
      refreshControls();
      return;
    }
    currentStatus.textContent = '선택한 기간의 목표를 조회하고 있습니다.';
    try {
      const row = await fetchPeriod(ctx, scope);
      if (request !== lookup) return;
      activeRow = row;
      setTargets(row?.targets);
      baseTargets = rawTargets();
      settled = true;
      currentStatus.textContent = row ? '등록된 기간 목표를 불러왔습니다.' : '새 기간 목표입니다.';
    } catch (error) {
      if (request !== lookup) return;
      currentStatus.textContent = errorMessage(error);
      retry.hidden = false;
    } finally {
      if (request === lookup) refreshControls();
    }
  }

  async function copyPrevious() {
    if (copy.disabled) return;
    const scope = readScope();
    const previous = { ...scope, from: previousWeekDate(scope.from), to: previousWeekDate(scope.to) };
    if (previous.from < MIN_DATE) {
      copyStatus.textContent = '조회할 수 있는 이전 기간이 없습니다.';
      return;
    }
    const request = lookup;
    const snapshot = rawTargets();
    const previousLabel = previous.from + ' ~ ' + previous.to;
    if (copyingToAll(scope)) {
      if (!confirmAction(`${previousLabel}의 구역·반별 목표를 이 기간에 각각 저장합니다. 복사되는 단계의 기존 값은 바뀝니다. 계속하시겠습니까?`)) return;
      saving = true;
      refreshControls();
      copyStatus.textContent = '지난주 목표를 복사해 저장하고 있습니다.';
      try {
        const { matched, updated } = await ctx.api.post(PERIOD_ENDPOINT + '/copy-previous-week', {
          ...scope, classMode: mode.value === 'class', allDistricts: !scope.districtCode,
          allClasses: mode.value === 'class' && !scope.className,
        });
        if (!matched) {
          copyStatus.textContent = previousLabel + '에 선택 범위의 목표가 없습니다.';
          return;
        }
        ctx.toast(updated ? `${number(updated)}개 구역·반의 목표를 복사해 저장했습니다.` : '이 기간의 목표가 이미 지난주 값과 같습니다.', 'ok');
        await preserveScrollPosition(ctx.container, async () => {
          dialog.close();
          try { await refresh(); } catch (error) { ctx.toast(errorMessage(error), 'error'); }
        });
      } catch (error) {
        copyStatus.textContent = errorMessage(error);
      } finally {
        saving = false;
        refreshControls();
      }
      return;
    }
    copying = true;
    refreshControls();
    copyStatus.textContent = previousLabel + ' 목표를 확인하고 있습니다.';
    try {
      const row = await fetchPeriod(ctx, previous);
      if (request !== lookup) return;
      if (!row) {
        copyStatus.textContent = previousLabel + '에 같은 구역·반의 목표가 없습니다.';
        return;
      }
      beforeCopy = snapshot;
      undo.hidden = false;
      setTargets(row.targets);
      copyStatus.textContent = previousLabel + ' 목표를 입력란에 채웠습니다. 저장을 누르면 이 기간에 반영됩니다.';
    } catch (error) {
      if (request === lookup) copyStatus.textContent = errorMessage(error);
    } finally {
      if (request === lookup) {
        copying = false;
        refreshControls();
      }
    }
  }

  const targetFields = h('fieldset', { class: 'goal-entry-targets' },
    h('legend', { text: '단계별 목표 건수' }),
    h('div', { class: 'goal-entry-grid' }, stageInputs.map(({ label }) => label)),
    h('p', { class: 'muted', text: '빈칸은 미설정으로 저장됩니다. 0건은 숫자 0으로 입력하세요.' }));
  const form = h('form', { oninput: () => { error.hidden = true; }, onsubmit: async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const scope = readScope();
    error.hidden = true;
    try {
      if (!validScope(scope)) throw new Error('목표를 저장할 구역·반과 기간을 확인해 주세요.');
      const targets = Object.fromEntries(stageInputs.map(({ code, control }) => [
        code, control.value === '' ? null : Number(control.value),
      ]));
      if (Object.values(targets).every((value) => value == null)) {
        if (!activeRow) throw new Error('한 단계 이상의 목표 건수를 입력해 주세요.');
        if (!confirmAction('이 기간에 등록한 모든 단계 목표를 해제하시겠습니까?')) return;
      }
      const batch = copyingToAll(scope);
      if (batch && !confirmAction('권한 내 선택한 구역·반의 이 기간 목표에 입력한 값을 각각 복사합니다. 같은 단계의 기존 값도 바뀝니다. 계속하시겠습니까?')) return;
      saving = true;
      refreshControls();
      form.setAttribute('aria-busy', 'true');
      submit.textContent = '저장 중…';
      if (batch) {
        const { updated } = await ctx.api.post(PERIOD_ENDPOINT + '/batch', { ...scope, targets,
          allDistricts: !scope.districtCode, allClasses: mode.value === 'class' && !scope.className });
        ctx.toast(`${number(updated)}개 기간 목표에 복사했습니다.`, 'ok');
      } else {
        await saveRow(ctx, PERIOD_ENDPOINT, activeRow || {}, { ...scope, targets });
        ctx.toast('저장되었습니다.', 'ok');
      }
      await preserveScrollPosition(ctx.container, async () => {
        dialog.close();
        await refresh();
      });
    } catch (failure) {
      if (dialog.open) {
        error.textContent = errorMessage(failure);
        error.hidden = false;
        error.focus();
      }
    } finally {
      saving = false;
      form.removeAttribute('aria-busy');
      submit.textContent = '전체 단계 목표 저장';
      refreshControls();
    }
  } }, h('div', { class: 'goal-dialog-body' },
    h('div', { class: 'goal-dialog-fields' }, field('목표 대상', mode), field('기간 단위', unit),
      field('시작일', from), field('종료일', to), field('구역 범위', district), classField),
    h('div', { class: 'goal-dialog-tools' }, h('div', { class: 'actions' }, copy, undo, retry), currentStatus, copyStatus),
    targetFields),
  h('footer', { class: 'goal-dialog-foot' }, error, h('div', { class: 'actions' }, cancel, submit)));
  const dialog = h('dialog', { class: 'goal-period-dialog', 'aria-labelledby': 'goal-period-dialog-title',
    oncancel: (event) => { if (saving) event.preventDefault(); },
    onclose: () => {
      lookup++;
      dialog.remove();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    } },
  h('header', { class: 'goal-dialog-head' }, h('h2', { id: 'goal-period-dialog-title',
    text: original ? '기간 목표 상세 · 수정' : '구역·반 목표 한 번에 입력' }), close), form);
  ctx.container.append(dialog);
  dialog.showModal();
  if (original) {
    baseTargets = rawTargets();
    refreshControls();
  } else {
    [mode, unit, district, classSelect, from, to].forEach((control) => {
      control.addEventListener('change', (event) => void choosePeriod(event));
    });
    void choosePeriod();
  }
}

export async function mount(ctx) {
  if (!document.getElementById('activity-goals-style')) document.head.append(h('link',
    { id: 'activity-goals-style', rel: 'stylesheet', href: '/assets/css/activity-goals.css' }));
  if (!document.getElementById('goal-period-dialog-style')) document.head.append(h('link',
    { id: 'goal-period-dialog-style', rel: 'stylesheet', href: '/assets/css/goal-period-dialog.css' }));
  ctx.container.classList.add('activity-goal-view', 'goals-view');
  const calendar = await ctx.api.get('/api/auth/calendar').catch(() => null) || {};
  if(!ctx.container.isConnected)return;
  return mountData(ctx, {
    periodDefaults: calendar,
    xlsx: 'goals.xlsx', exportHost: ctx.pageActions,
    fields: (data, values) => {
      const period = reportPeriod(input('from', values.from, { type: 'date' }), input('to', values.to, { type: 'date' }),
        { ...calendar, all: true });
      const presets = period.querySelector('.report-presets');
      presets.remove();
      presets.setAttribute('role', 'group');
      return [period, presets,
        field('구역', districtSelect(data.districts, 'scope', districtKey(values))),
        field('반', select([['', '전체 반'], ...data.classes.filter(code => code !== '0B').map((code) => [code, data.classOptions?.[code] || code])],
          values.className, { name: 'className' })),
        field('단계', select([['', '전체 단계'], ...data.stages.map((row) => [row.code, row.name])], values.stage, { name: 'stage' })),
      ];
    },
    render(data, values, context, refresh) {
      const canWrite = context.permissions?.write && Array.isArray(data.periods);
      const rows = periodRows(data);
      const shown = values.stage ? rows.filter((row) => row.targets[values.stage] != null) : rows;
      const open = async (row, classMode = false) => {
        const settings = await calendar;
        if (context.container.isConnected && !context.container.querySelector('.goal-period-dialog[open]')) {
          goalEditor(context, data, values, refresh, row, settings?.weekStart ?? 0, classMode);
        }
      };
      const openDetail = (item) => {
        const row = rows.find((period) => periodKey(period) === periodKey(item));
        if (row) open(row);
      };
      return [
        goalMatrix(data.stages, shown.filter(row => !row.className), canWrite, open),
        goalMatrix(data.stages, shown.filter(row => row.className), canWrite, open, true),
        data.items.length ? h('details', { class: 'goal-achievement-details' },
          h('summary', { text: '단계별 실적 상세' }),
          goalTable('기간별 목표와 실적 (' + number(data.items.length) + '건)', [
            column('districtName', '구역', districtName), column('className', '반', className),
            column('periodUnit', '기간 구분', (row) => PERIODS[row.periodUnit] || row.periodUnit),
            column('from', '시작일'), column('to', '종료일'), column('stageName', '단계', stageName),
            column('target', '목표', (row) => number(row.target)),
            column('actual', '실적', (row) => number(row.actual)),
            column('shortfall', '미달', (row) => number(row.shortfall)),
            column('rate', '달성률', (row) => row.rate == null ? '—'
              : badge(Number(row.rate).toFixed(1) + '%', Number(row.rate) >= 100 ? 'ok' : 'warn')),
            ...(canWrite ? [column('actions', '관리', (row) => editorActions(context, ITEM_ENDPOINT, row, openDetail, refresh, '해제'))] : []),
          ], data.items)) : null,
      ];
    },
  });
}
