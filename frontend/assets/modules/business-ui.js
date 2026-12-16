import { clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { queryPeriodDefaults } from './report-view.js';
import { preserveScrollPosition } from '../js/scroll-position.js';

export const column = (key, label, render) => ({ key, label, render });
export const input = (name, value = '', attrs = {}) => h('input', { name, value, ...attrs });
export const action = (text, onclick, style = '') =>
  h('button', { type: 'button', class: `btn ${style}`.trim(), text, onclick });

export function districtKey(row) {
  return row.regionCode && row.districtCode ? JSON.stringify([row.regionCode, row.districtCode]) : '';
}

export function districtSelect(districts, name = 'scope', value = '', emptyLabel = '전체 구역') {
  return select([['', emptyLabel], ...districts.map((row) => [districtKey(row),
    [row.regionName || row.regionCode, row.districtName || row.districtCode].join(' / ')])], value, { name });
}

export function queryValues(form) {
  const values = Object.fromEntries(new FormData(form));
  const scope = values.scope;
  delete values.scope;
  if (scope) [values.regionCode, values.districtCode] = JSON.parse(scope);
  return values;
}

export function anyText(row, term, keys) {
  const keyword = (term || '').trim().toLocaleLowerCase();
  return !keyword || keys.some((key) => String(row[key] || '').toLocaleLowerCase().includes(keyword));
}

export async function mountData(ctx, view) {
  const page = ctx.container;
  const base = `/api/programs/${ctx.programId}`;
  const clientKeys = view.clientKeys || [];
  const stateKey = view.searchStateKey || 'business.filters';
  if(view.periodDefaults) {
    const range=queryPeriodDefaults(view.periodDefaults);
    view.defaults={...view.defaults,...range};
    view.resetDefaults={...view.resetDefaults,...range};
    const marker=stateKey+'.period-default-v2';
    if(ctx.viewState && !ctx.viewState.get(marker,false)) {
      ctx.viewState.set(stateKey,{...(ctx.viewState.get(stateKey,{})||{}),...range,allPeriod:'false'});
      ctx.viewState.set(marker,true);
    }
  }
  // This list belongs only to mountData's read filters, never editor fields.
  const searchNames = new Set(['from','to','scope','regionCode','districtCode','programId','q','socialStatus',
    'className','employment','classification2','classification','allPeriod','ageFrom','ageTo','ageUnknown',
    'asOf','regionFilter','use','stage','group']);
  const saved = ctx.viewState?.get(stateKey, {}) || {};
  const restored = Object.fromEntries(Object.entries(saved)
    .filter(([key,value]) => searchNames.has(key) && ['string','boolean'].includes(typeof value))
    .map(([key,value]) => [key,typeof value === 'boolean' ? value ? 'true' : '' : value]));
  if (restored.scope) { try { const pair = JSON.parse(restored.scope);
    if (Array.isArray(pair) && pair.length === 2 && pair.every(value => typeof value === 'string')) [restored.regionCode,restored.districtCode] = pair;
  } catch {} }
  delete restored.scope;
  const allowed = ctx.me?.dataScope;
  if (allowed?.type === 'ORG') {
    const districts = allowed.districts || [];
    if ((restored.regionCode || restored.districtCode) && !districts.some(row =>
      row.regionCode === restored.regionCode && row.districtCode === restored.districtCode)) {
      delete restored.regionCode; delete restored.districtCode;
    }
    if (restored.regionFilter && !districts.some(row => row.regionCode === restored.regionFilter)) delete restored.regionFilter;
  }
  if (view.emptyPeriodIsAll && (Object.hasOwn(restored,'from') || Object.hasOwn(restored,'to')))
    restored.allPeriod = String(!restored.from || !restored.to);
  let values = { ...view.defaults, ...restored };
  for (const [key,value] of ctx.initialQuery || []) if (searchNames.has(key) && key !== 'scope') values[key] = value;
  let restoreRecovery = Object.keys(restored).length > 0 && !ctx.initialQuery?.size;
  let filterBinding;
  let busy = false;
  let lastQuery = '';
  let hasResult = false;
  const controls = h('section', { class: 'panel business-filters', hidden: true });
  const result = h('section', { class: 'panel business-results', hidden: true });
  const status = h('div', { class: 'business-status' });
  let exportButton;
  clear(page).append(controls, ...[view.navigation, status, result].filter(Boolean));

  function load() {
    return preserveScrollPosition(page, loadData);
  }

  async function loadData() {
    if (busy) return;
    busy = true;
    const focused = document.activeElement;
    const refocus = controls.contains(focused);
    const controlName = refocus ? focused.name : '';
    const fields = [...controls.querySelectorAll('button, input, select, textarea')].filter((element) => !element.disabled);
    fields.forEach((element) => { element.disabled = true; });
    if (exportButton) exportButton.disabled = true;
    result.setAttribute('aria-busy', 'true');
    status.replaceChildren(notice('info', '자료를 조회하는 중입니다.'));
    const queryString = () => {
      const params = new URLSearchParams();
      Object.entries(values).forEach(([key, value]) => {
        if (value !== '' && !clientKeys.includes(key)) params.set(key, value);
      });
      return params.size ? '?' + params.toString() : '';
    };
    let query = queryString();
    const canRecover = restoreRecovery;
    restoreRecovery = false;
    let success = false;
    try {
      let data;
      try { data = await ctx.api.get(base + (view.path || '/data/list') + query); }
      catch (error) {
        if (!canRecover || ![400,403].includes(error.status)) throw error;
        // Removed options or a narrowed data scope must not trap the page before filters exist.
        ctx.viewState?.set(stateKey, {});
        values = { ...(view.resetDefaults || view.defaults) };
        query = queryString();
        data = await ctx.api.get(base + (view.path || '/data/list') + query);
        ctx.toast?.('저장한 검색 조건을 복원할 수 없어 기본 조건으로 조회했습니다.', 'info');
      }
      lastQuery = query;
      renderControls(data);
      const content = view.render(data, values, ctx, load).filter(Boolean);
      clear(result).append(...content);
      hasResult = true;
      result.hidden = false;
      success = true;
      clear(status);
    } catch (error) {
      status.replaceChildren(h('section', { class: 'panel business-feedback' },
        view.errorTitle ? h('h3', {}, icon('file'), view.errorTitle) : null, notice('error', errorMessage(error)),
        hasResult ? h('p', { class: 'muted', text: '아래에는 이전 조회 결과가 표시됩니다.' }) : null,
        action('다시 조회', load, 'small')));
    } finally {
      busy = false;
      result.removeAttribute('aria-busy');
      fields.forEach((element) => { element.disabled = false; });
      if (exportButton) exportButton.disabled = !success;
      if (refocus && page.isConnected && document.activeElement === document.body) {
        const replacement = [...controls.querySelectorAll('input, select, textarea')].find((element) => controlName && element.name === controlName);
        (replacement || controls.querySelector('button[type="submit"]'))?.focus({ preventScroll: true });
      }
    }
  }

  function renderControls(data) {
    const fields = view.fields(data, values).filter(Boolean);
    if (!fields.length) {
      controls.hidden = true;
      return;
    }
    controls.hidden = false;
    const submit = h('button', { class: 'btn primary', type: 'submit', text: '조회' });
    const form = h('form', { class: 'row dashboard-reading-filters', onsubmit: (event) => {
      event.preventDefault();
      if (busy) return;
      values = queryValues(form);
      filterBinding?.capture();
      load();
    } }, fields, submit);
    const reset = action('초기화', () => {
      values = { ...(view.resetDefaults || view.defaults) };
      for (const control of form.querySelectorAll('input[name],select[name]')) {
        if (!searchNames.has(control.name) || control.type === 'hidden') continue;
        const next = control.name === 'scope' ? districtKey(values) : values[control.name] ?? '';
        if (control.type === 'checkbox') control.checked = next === true || next === 'true';
        else control.value = String(next);
      }
      filterBinding?.capture();
      void load();
    }, 'ghost');
    const footer = form.querySelector('[data-filter-actions]');
    if (footer) footer.append(reset, submit);
    else form.append(reset);
    if (ctx.permissions?.export && view.xlsx) {
      exportButton?.remove();
      exportButton = action(view.exportLabel || '엑셀 내보내기', async () => {
        try {
          await ctx.api.download(base + '/export' + lastQuery, view.xlsx);
        } catch (error) {
          status.replaceChildren(notice('error', errorMessage(error)));
        }
      });
      exportButton.prepend(icon('download'));
      exportButton.dataset.businessExport = '';
      (view.exportHost || footer || form).append(exportButton);
    }
    clear(controls).append(form);
    const registered = Object.fromEntries([...form.querySelectorAll('input[name],select[name]')]
      .filter(control => searchNames.has(control.name) && !['hidden','password','file'].includes(control.type))
      .map(control => [control.name,control]));
    if(ctx.initialQuery?.size)ctx.viewState?.set(stateKey,Object.fromEntries(Object.entries(registered).map(([key,control])=>[key,control.type==='checkbox'?control.checked:control.value])));
    filterBinding = ctx.viewState?.bind(stateKey, registered, { afterRestore() {
      const from = form.elements.namedItem('from'), to = form.elements.namedItem('to');
      if (from && to) { from.max = to.value; to.min = from.value; }
      values = queryValues(form);
    } });
  }

  await load();
}

export function section(title, columns, rows, emptyText) {
  return h('section', {}, h('h3', { text: title }), table(columns, rows, emptyText));
}

export function dateFields(values) {
  return [
    field('시작일', input('from', values.from, { type: 'date' })),
    field('종료일', input('to', values.to, { type: 'date' })),
  ];
}

export function editor(ctx, heading, fields, save, refresh,
  { framed = false, submitText = '저장', busyText = '저장 중…', successText = '저장되었습니다.' } = {}) {
  const status = h('p', { class: 'notice error', role: 'alert', hidden: true, tabindex: -1 });
  const submitLabel = h('span', { text: submitText });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, framed && icon('check'), submitLabel);
  const cancel = action('취소', () => dialog.close());
  const close = framed ? h('button', { class: 'btn business-editor-close', type: 'button', 'aria-label': '닫기',
    onclick: () => dialog.close() }, icon('close')) : null;
  const label = h('h3', { id: 'business-editor-title', text: heading });
  const body = h('div', { class: 'grid2 business-editor-fields' }, fields);
  const form = h('form', { onsubmit: async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    cancel.disabled = true;
    if (close) close.disabled = true;
    form.setAttribute('aria-busy', 'true');
    body.inert = true;
    submitLabel.textContent = busyText;
    status.hidden = true;
    try {
      await save(queryValues(form));
    } catch (error) {
      status.textContent = errorMessage(error);
      status.hidden = false;
      submit.disabled = false;
      cancel.disabled = false;
      if (close) close.disabled = false;
      submitLabel.textContent = submitText;
      form.removeAttribute('aria-busy');
      body.inert = false;
      status.focus();
      return;
    }
    await preserveScrollPosition(ctx.container, async () => {
      dialog.close();
      ctx.toast(successText, 'ok');
      try { await refresh(); } catch (error) { ctx.toast(errorMessage(error), 'error'); }
    });
  } },
  framed ? h('div', { class: 'business-editor-scroll' }, body, status) : [body, status],
  h('div', { class: 'actions business-editor-actions' }, cancel, submit));
  const dialog = h('dialog', { class: framed ? 'panel business-editor business-editor-framed' : 'panel business-editor',
    'aria-labelledby': 'business-editor-title',
    onclose: () => dialog.remove(), oncancel: (event) => { if (submit.disabled) event.preventDefault(); } },
  framed ? h('header', { class: 'business-editor-head' }, label, close) : label, form);
  ctx.container.append(dialog);
  dialog.showModal();
  dialog.querySelector('input:not([type="hidden"]), select, textarea')?.focus();
}

export function editorActions(ctx, endpoint, row, open, refresh, operation = '삭제') {
  const url = endpoint + '/' + encodeURIComponent(row.id);
  const controls = h('div', { class: 'actions' }, action('편집', () => open(row)));
  controls.append(action(operation, async (event) => {
    if (!confirmAction(`이 자료를 ${operation}하시겠습니까?`)) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await ctx.api.del(url + '?version=' + encodeURIComponent(row.version));
      ctx.toast(`${operation}되었습니다.`, 'ok');
      await refresh();
    } catch (error) {
      ctx.toast(errorMessage(error), 'error');
      button.disabled = false;
    }
  }));
  return controls;
}

export async function saveRow(ctx, endpoint, row, body) {
  if (row.id) {
    return ctx.api.put(endpoint + '/' + encodeURIComponent(row.id), { ...body, version: row.version });
  }
  return ctx.api.post(endpoint, body);
}
