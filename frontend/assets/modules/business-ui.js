import { clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';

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
  let values = { ...view.defaults };
  let busy = false;
  let lastQuery = '';
  let hasResult = false;
  const controls = h('section', { class: 'panel business-filters', hidden: true });
  const result = h('section', { class: 'panel business-results', hidden: true });
  const status = h('div', { class: 'business-status' });
  let exportButton;
  clear(page).append(controls, status, result);

  async function load() {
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
    const params = new URLSearchParams();
    Object.entries(values).forEach(([key, value]) => {
      if (value !== '' && !clientKeys.includes(key)) params.set(key, value);
    });
    const query = params.size ? '?' + params.toString() : '';
    let success = false;
    try {
      const data = await ctx.api.get(base + (view.path || '/data/list') + query);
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
      load();
    } }, fields, submit);
    const reset = action('초기화', () => {
      values = { ...view.defaults };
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

export function editor(ctx, heading, fields, save, refresh, { framed = false, submitText = '저장' } = {}) {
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
    submitLabel.textContent = '저장 중…';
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
      status.focus();
      return;
    }
    dialog.close();
    ctx.toast('저장되었습니다.', 'ok');
    try { await refresh(); } catch (error) { ctx.toast(errorMessage(error), 'error'); }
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
