import { badge, confirmAction, errorMessage, field, h, select } from '../js/ui.js';
import { action, column, dateFields, districtKey, districtSelect, editor, editorActions, input, mountData, saveRow, section } from './business-ui.js';

const PERIODS = { week: '주간', month: '월간', custom: '직접 지정' };
const PERIOD_ENDPOINT = '/api/programs/goals/data/periods';
const ITEM_ENDPOINT = '/api/programs/goals/data/items';
const LIST_ENDPOINT = '/api/programs/goals/data/list';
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

function goalMatrix(stages, rows, canWrite, open) {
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
  const matrix = section('구역·반별 기간 목표', columns, rows, '조회 조건에 등록된 목표가 없습니다.');
  matrix.classList.add('goal-matrix');
  const scroll = matrix.querySelector('.table-wrap');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', '구역·반별 기간 목표 표');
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

function goalEditor(ctx, data, filters, refresh, original) {
  const initial = original || filters;
  const projection = [...data.stages];
  const mode = select([['district', '구역별'], ['class', '반별']], initial.className ? 'class' : 'district',
    { disabled: Boolean(original) });
  const district = districtSelect(data.districts, 'scope', districtKey(initial), '전체 구역');
  const districtLabel = district.options[0];
  const classSelect = select([['', '반 선택'], ...data.classes.map((code) => [code, data.classOptions?.[code] || code])],
    initial.className, { name: 'className', disabled: Boolean(original) });
  const classField = field('반', classSelect);
  const from = input('from', initial.from, { type: 'date', required: true, min: '1000-01-01', max: '9999-12-31', readOnly: Boolean(original) });
  const to = input('to', initial.to, { type: 'date', required: true, min: '1000-01-01', max: '9999-12-31', readOnly: Boolean(original) });
  district.disabled = Boolean(original);
  const stageInputs = projection.map(({ code, name }, i) => {
    const control = input(code, original?.targets?.[code] ?? '', { type: 'number', min: 0, max: data.targetLimit, step: 1,
      inputmode: 'numeric', autocomplete: 'off', autofocus: Boolean(original) && i === 0 });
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

  function rawTargets() {
    return Object.fromEntries(stageInputs.map(({ code, control }) => [code, control.value]));
  }

  function setTargets(targets) {
    stageInputs.forEach(({ code, control }) => { control.value = targets?.[code] ?? ''; });
  }

  function validScope(scope) {
    return Boolean(scope.from && scope.to && from.validity.valid && to.validity.valid && scope.from <= scope.to
      && (mode.value === 'class' ? scope.className : scope.districtCode));
  }

  function clearCopy(message = '') {
    copyStatus.textContent = message;
    beforeCopy = null;
    undo.hidden = true;
  }

  function refreshControls() {
    const isClass = mode.value === 'class';
    districtLabel.textContent = isClass ? '전체 구역' : '구역 선택';
    district.required = !isClass;
    classSelect.required = isClass;
    classField.hidden = !isClass;
    const active = settled && validScope(readScope()) && !saving;
    stageInputs.forEach(({ control }) => { control.disabled = !active || copying; });
    copy.disabled = !active || copying || Boolean(beforeCopy);
    undo.disabled = !active || copying;
    const submit = from.closest('form')?.querySelector('[type="submit"]');
    if (submit && !saving) submit.disabled = !active || copying;
  }

  async function choosePeriod() {
    if (saving) return;
    const scope = readScope();
    if (settled && selected && periodKey(selected.scope) === periodKey(scope)) {
      refreshControls();
      return;
    }
    const dirty = stageInputs.some(({ code, control }) => control.value !== (baseTargets[code] ?? ''));
    if (selected && periodKey(selected.scope) !== periodKey(scope) && dirty
        && !confirmAction('선택을 바꾸면 이 기간에 입력한 내용이 사라집니다. 계속하시겠습니까?')) {
      mode.value = selected.mode;
      classSelect.value = selected.classValue;
      district.value = selected.districtValue;
      from.value = selected.scope.from;
      to.value = selected.scope.to;
      refreshControls();
      return;
    }
    selected = { scope, mode: mode.value, classValue: classSelect.value, districtValue: district.value };
    const request = ++lookup;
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
    currentStatus.textContent = '선택한 기간의 목표를 조회하고 있습니다.';
    try {
      const row = await fetchPeriod(ctx, scope);
      if (request !== lookup) return;
      activeRow = row;
      setTargets(row?.targets);
      baseTargets = rawTargets();
      settled = true;
      currentStatus.textContent = row ? '등록된 기간 목표를 불러왔습니다. 저장하면 같은 행이 갱신됩니다.'
        : '새 기간 목표입니다.';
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
    if (previous.from < '1000-01-01') {
      copyStatus.textContent = '조회할 수 있는 이전 기간이 없습니다.';
      return;
    }
    const request = lookup;
    const snapshot = rawTargets();
    const previousLabel = previous.from + ' ~ ' + previous.to;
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
    h('p', { class: 'muted', text: '빈칸은 미설정으로 저장됩니다. 0건은 숫자 0으로 입력하세요.' }),
    h('div', { class: 'goal-entry-grid' }, stageInputs.map(({ label }) => label)));
  const fields = [
    field('목표 구분', mode), field('구역', district), classField, field('시작일', from), field('종료일', to),
    h('div', { class: 'goal-entry-wide' }, currentStatus, retry),
    targetFields, h('div', { class: 'goal-entry-copy goal-entry-wide' }, h('div', { class: 'actions' }, copy, undo), copyStatus),
  ];
  editor(ctx, original ? '기간 목표 편집' : '기간 목표 등록', fields, async () => {
    const scope = readScope();
    if (!settled || copying || !validScope(scope)) throw new Error('목표를 저장할 구역·반과 기간을 확인해 주세요.');
    const targets = Object.fromEntries(stageInputs.map(({ code, control }) => [code, control.value === '' ? null : Number(control.value)]));
    if (!activeRow && Object.values(targets).every((value) => value == null)) {
      throw new Error('한 단계 이상의 목표 건수를 입력해 주세요.');
    }
    if (activeRow && Object.values(targets).every((value) => value == null)
        && !confirmAction('이 기간에 등록한 모든 단계 목표를 해제하시겠습니까?')) {
      throw new Error('입력한 내용을 유지했습니다.');
    }
    saving = true;
    refreshControls();
    try {
      await saveRow(ctx, PERIOD_ENDPOINT, activeRow || {}, { ...scope, targets });
    } finally {
      saving = false;
      refreshControls();
    }
  }, refresh);
  if (original) {
    baseTargets = rawTargets();
    currentStatus.textContent = '선택한 구역·반과 기간의 단계별 목표를 수정합니다.';
    refreshControls();
  } else {
    [mode, district, classSelect, from, to].forEach((control) => control.addEventListener('change', () => void choosePeriod()));
    void choosePeriod();
  }
}

export async function mount(ctx) {
  if (!document.getElementById('activity-goals-style')) document.head.append(h('link',
    { id: 'activity-goals-style', rel: 'stylesheet', href: '/assets/css/activity-goals.css' }));
  ctx.container.classList.add('activity-goal-view', 'goals-view');
  return mountData(ctx, {
    xlsx: 'goals.xlsx',
    fields: (data, values) => [
      ...dateFields(values),
      field('구역', districtSelect(data.districts, 'scope', districtKey(values))),
      field('반', select([['', '전체 반'], ...data.classes.map((code) => [code, data.classOptions?.[code] || code])],
        values.className, { name: 'className' })),
      field('단계', select([['', '전체 단계'], ...data.stages.map((row) => [row.code, row.name])], values.stage, { name: 'stage' })),
    ],
    render(data, values, context, refresh) {
      const canWrite = context.permissions?.write && Array.isArray(data.periods);
      const rows = periodRows(data);
      const shown = values.stage ? rows.filter((row) => row.targets[values.stage] != null) : rows;
      const open = (row) => goalEditor(context, data, values, refresh, row);
      const openDetail = (item) => {
        const row = rows.find((period) => periodKey(period) === periodKey(item));
        if (row) open(row);
      };
      return [
        canWrite ? h('div', { class: 'activity-goal-toolbar actions' }, action('목표 등록', () => open(), 'primary')) : null,
        goalMatrix(data.stages, shown, canWrite, open),
        data.items.length ? h('details', { class: 'goal-achievement-details' },
          h('summary', { text: '단계별 실적 상세' }),
          section('기간별 목표와 실적 (' + number(data.items.length) + '건)', [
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
