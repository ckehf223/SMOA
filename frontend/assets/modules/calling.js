import { clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { ApiError, refreshCsrf } from '../js/api.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { preserveScrollPosition } from '../js/scroll-position.js';
import { mobileRecordList } from './mobile-record-list.js';
import { seedQueryPeriod, calendarPeriod, weekNavigation } from './report-view.js';
import { callingReportText, initialReportDay, reportQuery } from './calling-report.js';
import { icon } from '../js/icons.js';

const manage = '/api/programs/callingManage';
const integer = new Intl.NumberFormat('ko-KR');
const number = (n) => integer.format(n ?? 0);
const rate = (n, digits = 1) => Number.isFinite(n) ? n.toFixed(digits) + '%' : '—';
const lagDays = (n) => Number.isFinite(n) ? new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 }).format(n) + '일' : '—';
const seoulDay = (now = Date.now()) => new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
const composite = (d) => [d.regionCode, d.districtCode].join('|');
const empty = (label) => [['', label]];
const button = (label, onclick, style = '', attrs = {}) =>
  h('button', { type: 'button', class: ('btn ' + style).trim(), text: label, onclick, ...attrs });

function actionButton(label, glyph, onclick, style = '') {
  const action = button(label, onclick, ('calling-icon-button ' + style).trim());
  action.prepend(icon(glyph));
  return action;
}

function callingTable(columns, rows, label, { rowHeader = 0, emptyText } = {}) {
  if (!rows.length) return h('div', { class: 'calling-empty', role: 'status', 'aria-label': label },
    icon('file'), h('p', { text: emptyText || '조회 조건에 맞는 콜링 기록이 없습니다.' }));
  const wrap = table(columns, rows, emptyText);
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', label);
  const headings = wrap.querySelectorAll('thead th');
  headings.forEach((heading, i) => {
    heading.scope = 'col';
    if (columns[i].numeric) heading.classList.add('calling-numeric');
  });
  for (const row of wrap.querySelectorAll('tbody tr')) {
    Array.from(row.cells).forEach((cell, i) => {
      if (columns[i].numeric) cell.classList.add('calling-numeric');
      if (i === rowHeader) {
        const heading = h('th', { scope: 'row' }, Array.from(cell.childNodes));
        cell.replaceWith(heading);
      }
    });
  }
  return wrap;
}

function openEditor(host, title, form, focus) {
  const opener = document.activeElement;
  const heading = h('h2', { id: 'calling-dialog-title', tabindex: '-1', text: title });
  const closeButton = button('×', () => { if (form.dataset.saving !== 'true') dialog.close(); }, 'ghost calling-dialog-close', { 'aria-label': '닫기' });
  const dialog = h('dialog', { class: 'panel calling-dialog', 'aria-labelledby': 'calling-dialog-title' },
    h('header', { class: 'calling-dialog-head' }, heading, closeButton), form);
  dialog.addEventListener('cancel', (event) => { if (form.dataset.saving === 'true') event.preventDefault(); });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (opener?.isConnected) opener.focus();
  }, { once: true });
  clear(host).append(dialog);
  dialog.showModal();
  if (matchMedia('(pointer: coarse)').matches) heading.focus();
  else focus.focus();
}

function run(ctx, task) {
  return async () => {
    try { await task(); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  };
}

function presetDates(key, options) {
  const day = options.today || seoulDay();
  if (key === 'today') return [day, day];
  return calendarPeriod(key, options.weekStart, day);
}

function resultFilter(values, multiple, memory) {
  if (!multiple) {
    const control = select([...empty('전체 결과'), ...values], '', { 'aria-label': '콜링 결과' });
    const saved=memory?.bind('result-filter',{result:control});
    return { control, close() {}, reset() { control.value = ''; saved?.capture(); }, query(params) { if (control.value) params.set('result', control.value); },
      update(next) { const current = control.value; clear(control).append(...select([...empty('전체 결과'),
        ...new Set([...next, ...(current ? [current] : [])])], current).children); } };
  }
  const stored=memory?.get('result-values',[]);
  const chosen = new Set(Array.isArray(stored)?stored.filter(value=>typeof value==='string'&&values.includes(value)).slice(0,100):[]);
  const remember=()=>memory?.set('result-values',[...chosen]);
  let available = values;
  const caption = h('summary', { text: '전체 결과', 'aria-label': '콜링 결과 선택' });
  const search = h('input', { type: 'search', placeholder: '저장된 결과 검색', maxlength: 100, 'aria-label': '저장된 콜링 결과 검색' });
  const list = h('div', { class: 'calling-result-choices', role: 'group', 'aria-label': '저장된 콜링 결과' });
  const status = h('small', { class: 'muted', role: 'status' });
  const describe = () => {
    caption.textContent = chosen.size === 0 ? '전체 결과' : chosen.size === 1 ? [...chosen][0] : chosen.size + '개 결과 선택';
    caption.title = chosen.size ? [...chosen].join(' · ') : '전체 결과';
    status.textContent = chosen.size ? chosen.size + '개 결과를 선택했습니다. 조회를 누르면 적용됩니다.' : '선택하지 않으면 전체 결과를 조회합니다.';
  };
  const render = () => {
    const key = search.value.trim().toLocaleLowerCase('ko-KR');
    const matches = [...new Set([...available, ...chosen])].filter(value => value.toLocaleLowerCase('ko-KR').includes(key));
    clear(list).append(...matches.map(value => h('label', { class: 'calling-result-choice' },
      h('input', { type: 'checkbox', value, checked: chosen.has(value), onchange: event => {
        if (event.target.checked && chosen.size >= 100) {
          event.target.checked = false; status.textContent = '결과는 최대 100개까지 선택할 수 있습니다.'; return;
        }
        if (event.target.checked) chosen.add(value); else chosen.delete(value);
        describe();remember();
      } }), h('span', { text: value }))));
    if (!matches.length) list.append(h('p', { class: 'muted', text: available.length ? '검색한 결과가 없습니다.' : '저장된 결과가 없습니다.' }));
  };
  search.addEventListener('input', render);
  const valueSearch=memory?.bind('result-search',{search});
  const reset = () => { chosen.clear(); search.value = ''; render(); describe();remember();valueSearch?.capture(); };
  const control = h('details', { class: 'calling-result-picker' }, caption,
    h('div', { class: 'calling-result-popup' }, search, list, status, button('선택 해제 · 전체 결과', reset, 'small ghost')));
  control.addEventListener('keydown', event => { if (event.key === 'Escape') { control.open = false; caption.focus(); event.preventDefault(); } });
  render(); describe();
  return { control, close() { control.open = false; }, reset() { reset(); control.open = false; }, query(params) {
    if (chosen.size) params.set('results', JSON.stringify([...chosen]));
  }, update(next) { available = next; render(); } };
}

function buildFilters(ctx, options, isStats, submit) {
  const search = h('input', { type: 'search', maxlength: 200, placeholder: '대상자명, 인도자, 특이사항 등 검색' });
  const from = h('input', { type: 'date', 'aria-label': '시작일' });
  const to = h('input', { type: 'date', 'aria-label': '종료일' });
  const caller = select([...empty('전체 콜링자'), ...options.callers], '');
  const district = select([...empty('전체 구역'), ...options.districts.map(d => [composite(d), d.name])], '');
  const round = isStats ? select([...empty('전체 차수'), ...options.rounds.map(r => [r.value, r.label])], '') : null;
  const results = resultFilter(options.recordedResults ?? options.results, isStats, ctx.viewState);
  const ageFrom = isStats ? h('input', { type: 'number', min: 0, max: 120, step: 1, placeholder: '제한 없음', 'aria-label': '최소 나이' }) : null;
  const ageTo = isStats ? h('input', { type: 'number', min: 0, max: 120, step: 1, placeholder: '제한 없음', 'aria-label': '최대 나이' }) : null;
  const ageUnknown = isStats ? h('input', { type: 'checkbox', onchange: () => {
    ageFrom.disabled = ageTo.disabled = ageUnknown.checked;
    if (ageUnknown.checked) ageFrom.value = ageTo.value = '';
    ageTo.setCustomValidity('');
  } }) : null;
  const previousPeriod=ctx.viewState?.get('query-period','week');
  let active = ['all','today','yesterday','week','month',''].includes(previousPeriod)?previousPeriod:'week';
  const periods = [['yesterday', '어제'], ['today', '오늘'], ['week', '금주'], ['month', '금월'], ['all', '전체']];
  const submitFilters = () => {
    to.setCustomValidity(from.value && to.value && from.value > to.value ? '종료일은 시작일과 같거나 이후여야 합니다.' : '');
    if (ageTo) ageTo.setCustomValidity(ageFrom.value !== '' && ageTo.value !== '' && Number(ageFrom.value) > Number(ageTo.value)
      ? '최대 나이는 최소 나이와 같거나 커야 합니다.' : '');
    if (to.reportValidity() && (!ageTo || ageTo.reportValidity()) && (!ageFrom || ageFrom.reportValidity())) { results.close(); submit(); }
  };
  const setPeriod = (key) => {
    active = key;
    ctx.viewState?.set('query-period',key);
    for (const el of presets.children) el.setAttribute('aria-pressed', String(el.dataset.period === active));
  };
  const presets = h('div', { class: 'actions calling-periods', role: 'group', 'aria-label': '조회 기간 빠른 선택' }, periods.map(([key, label]) =>
    button(label, () => {
      const [start, end] = presetDates(key, options);
      from.value = start;
      to.value = end;
      for(const control of [from,to])control.dispatchEvent(new Event('input',{bubbles:true}));
      setPeriod(key);
      submitFilters();
    }, 'small', { 'data-period': key, 'aria-pressed': String(key === active) })));
  presets.prepend(...weekNavigation(from, to, options, () => { setPeriod(''); submitFilters(); }));
  for (const el of [from, to]) el.addEventListener('change', () => {
    setPeriod('');
    to.setCustomValidity('');
  });
  const form = h('form', { class: 'panel calling-filters', 'aria-label': '콜링 조회 조건', onsubmit: (event) => {
    event.preventDefault();
    submitFilters();
  } },
  h('div', { class: 'calling-filter-fields' },
    h('label', { class: 'field calling-filter-search' }, h('span', { class: 'field-label', text: '검색' }), search),
    h('fieldset', { class: 'calling-filter-dates' }, h('legend', { class: 'field-label', text: '조회 기간' }),
      h('div', { class: 'calling-date-range' }, from, h('span', { 'aria-hidden': 'true', text: '—' }), to)),
    field('콜링자', caller), field('구역', district), round ? field('차수', round) : null,
    h('div', { class: 'field calling-filter-result' }, h('span', { class: 'field-label', text: isStats ? '콜링 결과 · 여러 개 선택' : '콜링 결과' }), results.control),
    isStats ? h('fieldset', { class: 'calling-filter-ages' }, h('legend', { class: 'field-label', text: '나이 선택' }),
      h('div', { class: 'calling-age-range' }, ageFrom, h('span', { 'aria-hidden': 'true', text: '~' }), ageTo),
      h('label', { class: 'calling-age-unknown' }, ageUnknown, h('span', { text: '나이 미상만' }))) : null,
    h('button', { type: 'submit', class: 'btn primary', text: '조회' })),
  h('div', { class: 'calling-filter-foot' }, presets, button('초기화', () => {
    search.value = caller.value = district.value = '';
    seedQueryPeriod(ctx,'query-filters',{from,to},options);
    if (round) round.value = '';
    if (ageFrom) { ageFrom.value = ageTo.value = ''; ageUnknown.checked = false; ageFrom.disabled = ageTo.disabled = false; ageTo.setCustomValidity(''); }
    results.reset();
    setPeriod('week');
    remembered?.capture();submitFilters();
  }, 'small ghost')));
  const syncAges=()=>{if(ageUnknown){ageFrom.disabled=ageTo.disabled=ageUnknown.checked;if(ageUnknown.checked)ageFrom.value=ageTo.value='';}};
  seedQueryPeriod(ctx,'query-filters',{from,to},options);
  const remembered=ctx.viewState?.bind('query-filters',{search,from,to,caller,district,...(round?{round}:{}),...(ageFrom?{ageFrom,ageTo,ageUnknown}:{})},{afterRestore:syncAges});
  const defaultRange=presetDates('week',options);
  if(from.value===defaultRange[0]&&to.value===defaultRange[1])active='week';
  else if(active==='all'&&(from.value||to.value))active='';
  syncAges();setPeriod(active);
  return { form, caller, updateResults: results.update, query() {
    const params = new URLSearchParams();
    const [regionCode, districtCode] = district.value.split('|');
    Object.entries({ search: search.value.trim(), from: from.value, to: to.value, caller: caller.value,
      round: round?.value, regionCode, districtCode, ageFrom: ageFrom?.value, ageTo: ageTo?.value,
      ageUnknown: ageUnknown?.checked ? 'true' : '' }).forEach(([key, value]) => {
      if (value !== '' && value != null) params.set(key, value);
    });
    results.query(params);
    return params;
  } };
}

function roundColumns(digits = 1) {
  return [{ key: 'roundLabel', label: '차수' }, ...countColumns(digits)];
}

function countColumns(digits, successLabel = '연결') {
  return [
    { label: '콜링 건수', numeric: true, render: (row) => number(row.count) },
    { label: successLabel + ' 건수', numeric: true, render: (row) => number(row.successes) },
    { label: successLabel + '률', numeric: true, render: (row) => h('span', { class: 'calling-rate', text: rate(row.rate, digits) }) },
  ];
}

function periodLabel(from, to) {
  if (from && to) return from === to ? from : from + ' ~ ' + to;
  if (from) return from + '부터';
  if (to) return to + '까지';
  return '전체 기간';
}

function pageCount(offset, limit, total) {
  const first = total ? offset + 1 : 0;
  const last = Math.min(offset + limit, total);
  return '전체 ' + number(total) + '건' + (total ? ' · ' + number(first) + '–' + number(last) : '');
}

function reportDialog(ctx, host, usedQuery, summary, today) {
  const modes = { daily: '일일 결과', weekly: '주간 결과', range: '조회 기간' };
  let mode = 'daily', request = 0;
  const date = h('input', { type: 'date', required: true, min: '1000-01-01', max: '9999-12-31',
    value: initialReportDay(usedQuery, today), oninput: update });
  const dateField = field('기준일', date);
  const status = h('div', { class: 'muted', role: 'status' });
  const preview = h('textarea', { class: 'calling-report-preview', 'aria-label': '복사할 보고 내용', readonly: true, rows: 13 });
  const copy = button('', async () => {
    try {
      await navigator.clipboard.writeText(preview.value);
    } catch {
      preview.focus();
      preview.select();
      let copied = false;
      try { copied = document.execCommand?.('copy'); } catch { /* The preview remains selected. */ }
      if (!copied) {
        status.textContent = '자동 복사가 되지 않아 내용을 선택했습니다. 직접 복사해 주세요.';
        return;
      }
    }
    status.textContent = '보고 내용을 복사했습니다.';
  }, 'primary');
  const choices = Object.entries(modes).map(([key, label]) => button(label, () => {
    mode = key;
    update();
  }, 'small', { 'data-mode': key }));
  const form = h('div', { class: 'calling-editor calling-report-editor' },
    h('div', { class: 'calling-report-modes', role: 'group', 'aria-label': '보고 종류' }, choices),
    dateField, status, preview, h('div', { class: 'actions calling-dialog-foot' }, copy));
  openEditor(host, '콜링 결과 보고 복사', form, choices[0]);
  update();

  async function update() {
    const id = ++request;
    for (const choice of choices) {
      const active = choice.dataset.mode === mode;
      choice.classList.toggle('primary', active);
      choice.setAttribute('aria-pressed', String(active));
    }
    dateField.hidden = mode === 'range';
    copy.textContent = modes[mode] + ' 복사';
    copy.disabled = true;
    preview.value = '';
    if (mode !== 'range' && !date.validity.valid) {
      status.textContent = '기준일을 선택해 주세요.';
      return;
    }
    status.textContent = '콜링 결과를 조회하고 있습니다.';
    try {
      const params = mode === 'range' ? usedQuery : reportQuery(usedQuery, date.value, mode === 'weekly');
      const sameDates = ['from', 'to'].every(key => usedQuery.get(key) === params.get(key));
      const data = sameDates ? summary : await ctx.api.get(manage + '/summary?' + params);
      if (request !== id || !form.isConnected) return;
      preview.value = mode === 'range' ? data.report : callingReportText(data, params);
      preview.scrollTop = 0;
      const hint = { daily: '연결 명단은 콜링자/인도자/대상자 순입니다.', weekly: '토요일부터 금요일까지의 누적 결과입니다.',
        range: '현재 조회 기간의 결과입니다.' };
      const filtered = ['caller', 'search', 'districtCode', 'result'].some(key => params.has(key));
      status.textContent = (filtered ? '현재 조회 조건 적용 · ' : '') + hint[mode];
      copy.disabled = false;
    } catch (error) {
      if (request === id) status.textContent = errorMessage(error);
    }
  }
}

function reportPanel(ctx, summary, usedQuery, host, today) {
  const { totals, connected } = summary;
  const pairBox = h('div');
  const range = h('span', { class: 'muted', role: 'status' });
  const pairPageSizeKey = 'callingManage.connectedPairs';
  let pairPageSize = readTablePageSize(pairPageSizeKey, 10);
  const pairPageControl = tablePageSizeSelect(pairPageSizeKey, pairPageSize, (size) => {
    pairPageSize = size;
    pairs(0);
  });
  function pairs(offset) {
    const refocus = pairBox.querySelector('nav')?.contains(document.activeElement);
    const grid = callingTable([
      { key: 'caller', label: '콜링자' }, { label: '인도자', render: (row) => row.introducer || '미입력' },
      { key: 'personName', label: '대상자' },
    ], connected.slice(offset, offset + pairPageSize), '만픽 정보',
    { emptyText: '조회 조건에 맞는 만픽 기록이 없습니다.' });
    grid.dataset.tablePaging = 'external';
    grid.id = 'calling-pair-results';
    range.textContent = number(connected.length)+'건';
    range.setAttribute('aria-label',pageCount(offset,pairPageSize,connected.length));
    const pager = tablePagination({ page: Math.floor(offset / pairPageSize) + 1, pages: Math.ceil(connected.length / pairPageSize),
      label: '만픽 정보 페이지', controls: grid.id, onPage: (next) => pairs((next - 1) * pairPageSize) });
    clear(pairBox).append(grid, pager);
    if (refocus) pager.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
  }
  pairs(0);
  return h('section', { class: 'panel calling-panel', 'aria-labelledby': 'calling-report-title' },
    h('div', { class: 'calling-panel-head calling-report-head' },
      h('div', {}, h('h2', { id: 'calling-report-title', text: '콜링 전체 결과 보고' }),
        h('p', { class: 'muted', text: '조회 기간 ' + periodLabel(usedQuery.get('from'), usedQuery.get('to')) })),
      h('div', { class: 'actions' },
        h('strong', { class: 'calling-report-total', text: '총 ' + number(totals.count) + '건 중 ' + number(totals.successes) +
          '건 연결 (' + rate(totals.rate ?? 0, 0) + ')' }),
        button('결과 보고 복사', () => reportDialog(ctx, host, usedQuery, summary, today), 'small', { 'aria-haspopup': 'dialog' }),
        ctx.permissions.export ? button('결과 보고 엑셀', run(ctx, () =>
          ctx.api.download(manage + '/export/report.xlsx?' + usedQuery, 'SMOA-콜링-결과보고.xlsx')), 'small') : null)),
    h('div', { class: 'calling-report-grid' },
      h('section', { class: 'calling-report-rounds' }, h('h3', { text: '차수별 연결 결과' }), callingTable(roundColumns(0), summary.byRound, '차수별 연결 결과')),
      h('section', {}, h('div', { class: 'calling-report-head' }, h('div',{class:'table-section-title'},h('h3', { text: '만픽 정보' }),range),
        connected.length ? h('div', { class: 'actions' }, pairPageControl) : null), pairBox)));
}

function formMaker(ctx, options, host, record, afterSave) {
  const selectedName = h('strong', { text: record?.personName || '' });
  const selectedMeta = h('p', { class: 'muted' });
  const selectionStatus = h('p', { class: 'calling-target-name muted', role: 'status',
    text: record?.personUnlinked ? '대상자 미연결' : null });
  const selected = h('div', { class: 'calling-selected-target', role: 'group', 'aria-label': '선택한 대상자',
    hidden: !record, tabindex: '-1' }, selectedName, selectedMeta, selectionStatus);
  const setMeta = ({ code, introducer, districtName }) => {
    selectedMeta.textContent = [code, introducer && `인도자 ${introducer}`, districtName].filter(Boolean).join(' · ');
    selectedMeta.hidden = !selectedMeta.textContent;
  };
  if (record) setMeta({ ...record, code: record.personCode });
  const lookup = h('input', { type: 'search', maxlength: 100, placeholder: '이름 또는 식별번호', autocomplete: 'off' });
  const results = h('div', { class: 'calling-target-results', 'aria-live': 'polite' });
  let target = null;
  let request = 0;
  const search = async () => {
    const id = ++request;
    clear(results).append(notice('info', '대상자를 조회하고 있습니다.'));
    try {
      const found = await ctx.api.get(manage + '/targets?' + new URLSearchParams({ q: lookup.value.trim() }));
      if (id !== request || !results.isConnected) return;
      const choose = (row) => {
        target = row;
        selectedName.textContent = row.name;
        setMeta(row);
        selectionStatus.textContent = '';
        selected.hidden = false;
        clear(results);
        selected.focus();
      };
      clear(results).append(found.length ? h('ul', { class: 'calling-picker-matches', 'aria-label': '조회한 대상자' },
        found.map(row => h('li', {}, h('div', {}, h('strong', { text: row.name }),
          h('p', { class: 'muted', text: [row.code, row.districtName, row.introducer && `인도자 ${row.introducer}`, row.findingDate]
            .filter(Boolean).join(' · ') })),
        button('선택', () => choose(row), 'small', { 'aria-label': `${row.name} 대상 선택` }))))
        : notice('info', '검색 조건에 맞는 대상자가 없습니다.'));
    } catch (error) {
      if (id === request && results.isConnected) clear(results).append(notice('error', errorMessage(error)), button('다시 조회', search));
    }
  };
  lookup.addEventListener('input', () => {
    request++;
    clear(results);
  });
  lookup.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); search(); }
  });
  const date = h('input', { type: 'date', value: record?.date || options.today || seoulDay(), required: true });
  const time = h('input', { type: 'time', step: 1, value: record?.time || '' });
  const caller = h('input', { type: 'text', value: record?.caller || '', maxlength: 100, required: true, list: 'calling-known-callers' });
  const roundLabels = [...new Set(['신규', ...options.rounds.map((item) => item.label), ...(record?.roundLabel ? [record.roundLabel] : [])])];
  const round = select([...roundLabels, ['', '직접 입력']], record?.roundLabel || '신규');
  const customRound = h('input', { type: 'text', maxlength: 60, placeholder: '예: 5차, 수능인원', disabled: true, required: true });
  const customField = field('직접 입력할 차수 *', customRound);
  customField.hidden = true;
  round.addEventListener('change', () => {
    const custom = round.value === '';
    customRound.disabled = !custom;
    customField.hidden = !custom;
    if (custom) customRound.focus();
  });
  const result = h('input', { type: 'text', value: record?.resultText || '', maxlength: 100, required: true, list: 'calling-known-results' });
  const notes = h('textarea', { maxlength: 5000, rows: 3, text: record?.notes || '' });
  const status = h('div', { role: 'status', tabindex: '-1' });
  const saveLabel = record ? '수정 저장' : '콜링 기록 저장';
  const submit = h('button', { class: 'btn primary', type: 'submit', text: saveLabel });
  const form = h('form', { class: 'calling-editor', onsubmit: async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!record && !target) {
      clear(status).append(notice('warn', '대상자를 선택해 주세요.'));
      lookup.focus();
      return;
    }
    const body = { personId: target?.id, date: date.value, time: time.value, caller: caller.value, round: round.value || customRound.value,
      result: result.value, notes: notes.value, rowVersion: record?.rowVersion };
    const dialog = form.closest('dialog');
    const enabled = [...dialog.querySelectorAll('input, select, textarea, button')].filter(control => !control.disabled);
    form.dataset.saving = 'true';
    form.setAttribute('aria-busy', 'true');
    enabled.forEach(control => { control.disabled = true; });
    submit.textContent = '저장 중…';
    status.textContent = '콜링 기록을 저장하고 있습니다.';
    try {
      if (record) await ctx.api.put(manage + '/items/' + encodeURIComponent(record.id), body);
      else await ctx.api.post(manage + '/items', body);
    } catch (error) {
      clear(status).append(notice('error', errorMessage(error)));
      status.focus();
      return;
    } finally {
      delete form.dataset.saving;
      form.removeAttribute('aria-busy');
      enabled.forEach(control => { control.disabled = false; });
      submit.textContent = saveLabel;
    }
    await preserveScrollPosition(ctx.container, async () => {
      dialog.close();
      ctx.toast(record ? '콜링 기록을 수정했습니다.' : '콜링 기록을 추가했습니다.', 'ok');
      await afterSave();
    });
  } },
    h('div', { class: 'calling-picker' },
      h('div', { class: 'row calling-picker-search' },
        field(record ? '대상자 변경' : '대상자 검색', lookup), button('대상자 조회', search)),
      results, selected),
    h('div', { class: 'calling-field-grid' }, field('콜링날짜 *', date), field('콜링시간', time), field('콜링자 *', caller),
      field('차수 *', round), customField, field('콜링결과 *', result)),
    field('특이사항', notes),
    h('datalist', { id: 'calling-known-callers' }, options.callers.map(v => h('option', { value: v }))),
    h('datalist', { id: 'calling-known-results' }, options.results.map(v => h('option', { value: v }))),
    status, h('div', { class: 'actions calling-dialog-foot' }, button('취소', () => form.closest('dialog').close(), 'ghost'), submit));
  openEditor(host, record ? '콜링 기록 수정' : '콜링 기록 추가', form, lookup);
}

async function showTargetDetail(ctx, row) {
  const target = await ctx.api.get('/api/programs/people/items/' + encodeURIComponent(row.personId));
  const dialog = h('dialog', { class: 'panel calling-target-detail', 'aria-labelledby': 'calling-target-title' });
  const details = [
    ['식별번호', target.code], ['이름', target.name], ['성별', target.gender], ['나이', target.age],
    ['구역', row.districtName], ['인도자', target.introducerName || row.introducer], ['담당자', target.worker],
    ['단계', target.stageId], ['찾은 날짜', target.dateUnknown ? '미상' : target.foundDate],
    ['찾은 시간', target.foundTime], ['찾은 장소', target.place], ['사용 도구', target.tool],
  ];
  dialog.append(h('h2', { id: 'calling-target-title', text: '대상자 상세' }),
    h('dl', { class: 'detail' }, details.flatMap(([label, value]) => [h('dt', { text: label }), h('dd', { text: value ?? '—' })])),
    button('닫기', () => dialog.close()));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  ctx.container.append(dialog);
  dialog.showModal();
}

function recordTable(ctx, rows, options, formHost, reload) {
  const targetRead = ctx.me.permissions.people?.read;
  const person = (row) => h('div', {},
    targetRead && row.personId && !row.personDeleted ? button(row.personName || '—',
      run(ctx, () => showTargetDetail(ctx, row)), 'small ghost calling-target-link') : h('strong', { text: row.personName || '—' }),
    row.personCode ? h('small', { class: 'muted calling-record-subline', text: row.personCode }) : null,
    row.personUnlinked ? h('small', { class: 'muted calling-record-subline', text: '대상자 미연결' }) : null,
    row.personDeleted ? h('small', { class: 'muted calling-record-subline', text: '기록 당시 정보' }) : null);
  const columns = [
    { key: 'introducer', label: '인도자' }, { label: '인도자구역', render: (r) => {
      const label = r.districtName || r.area;
      if (r.districtCode) return label || r.districtCode;
      if (!label) return h('span', { class: 'muted', text: '미확인' });
      return h('div', {}, label, h('small', { class: 'muted calling-record-subline', text: '구역 미확인' }));
    } },
    { label: '대상자명', render: person }, { key: 'caller', label: '콜링자' },
    { key: 'date', label: '콜링날짜' }, { label: '콜링시간', render: (r) => r.time || h('span', { class: 'muted', text: '미입력' }) },
    { key: 'roundLabel', label: '차수' }, { label: '콜링결과', render: (r) =>
      h('div', { class: r.result === '만픽' ? 'calling-result-text calling-rate' : 'calling-result-text', text: r.resultText || r.result || '—' }) },
    { label: '특이사항', render: (r) => h('div', {
      class: 'calling-record-notes', text: r.notes || '—',
      tabindex: r.notes ? 0 : undefined, role: r.notes ? 'region' : undefined, 'aria-label': r.notes ? '특이사항' : undefined,
    }) },
  ];
  if (ctx.permissions.write) columns.push({ label: '관리', render: (row) =>
    h('div', { class: 'actions calling-row-actions' },
      button('수정', () => formMaker(ctx, options, formHost, row, reload), 'small ghost'),
      button('삭제', run(ctx, async () => {
        if (!confirmAction('이 콜링 기록을 삭제할까요?')) return;
        await ctx.api.del(manage + '/items/' + encodeURIComponent(row.id) + '?' + new URLSearchParams({ rowVersion: row.rowVersion }));
        ctx.toast('콜링 기록을 삭제했습니다.', 'ok');
        await reload();
      }), 'small danger')) });
  const grid = callingTable(columns, rows, '콜링 기록', { rowHeader: 2,
    emptyText: '조회 조건에 맞는 콜링 기록이 없습니다.' });
  return rows.length ? mobileRecordList(grid, 2) : grid;
}

async function uploadPreview(file, migration) {
  if (!file || file.size > 1000000 || !file.name.toLowerCase().endsWith('.xlsx')) {
    throw new Error('1MB 이하의 XLSX 파일을 선택해 주세요.');
  }
  const { header, token } = await refreshCsrf();
  const body = new FormData();
  body.set('file', file);
  const response = await fetch(manage + '/import/preview?migration=' + migration, {
    method: 'POST', credentials: 'same-origin', body, headers: { Accept: 'application/json', [header]: token },
  });
  if (response.status === 401) window.dispatchEvent(new CustomEvent('smoa:unauthorized'));
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    throw new ApiError(response.status, failure.code, failure.message || '엑셀을 읽지 못했습니다.');
  }
  return response.json();
}

function importEditor(ctx, mode, host, refresh) {
  const xlsx = mode !== 'report';
  const title = { normal: '엑셀 가져오기', migration: 'MIG 엑셀 가져오기', report: '콜링 일보 가져오기' }[mode];
  const source = xlsx ? h('input', { type: 'file', accept: '.xlsx', required: true })
    : h('textarea', { rows: 8, maxlength: 500000, placeholder: '콜링 배분 일보를 붙여넣으세요.', required: true });
  const date = xlsx ? null : h('input', { type: 'date' });
  const year = xlsx ? null : h('input', { type: 'text', inputmode: 'numeric', maxlength: 4, pattern: '[1-9][0-9]{3}' });
  const caller = xlsx ? null : h('input', { type: 'text', maxlength: 100 });
  const previewBox = h('div', { class: 'calling-preview', 'aria-live': 'polite' });
  const previewButton = h('button', { class: 'btn primary', type: 'submit', text: '미리보기' });
  const invalidate = () => clear(previewBox);
  for (const control of [source, date, year, caller].filter(Boolean)) {
    control.addEventListener(xlsx ? 'change' : 'input', invalidate);
  }
  function renderPreview(data) {
    const actions = h('div', { class: 'actions' });
    const applyStatus = h('div', { role: 'status', tabindex: '-1' });
    if (data.canApply) {
      const apply = button('콜링 기록 등록', async () => {
        if (apply.disabled) return;
        if (!confirmAction(number(data.validCount) + '개의 콜링 기록을 등록할까요?')) return;
        const dialog = form.closest('dialog');
        const enabled = [...dialog.querySelectorAll('input, select, textarea, button')].filter(control => !control.disabled);
        form.dataset.saving = 'true';
        enabled.forEach(control => { control.disabled = true; });
        apply.textContent = '등록 중…';
        applyStatus.textContent = '미리보기의 콜링 기록을 등록하고 있습니다.';
        let result;
        try {
          result = await ctx.api.post(manage + '/import/apply', { token: data.token });
        } catch (error) {
          clear(applyStatus).append(notice('error', errorMessage(error)));
          applyStatus.focus();
          return;
        } finally {
          delete form.dataset.saving;
          enabled.forEach(control => { control.disabled = false; });
          apply.textContent = '콜링 기록 등록';
        }
        dialog.close();
        ctx.toast('콜링 기록 ' + number(result.added) + '건을 등록했습니다. 중복 ' + number(result.skipped) + '건.', 'ok');
        await refresh();
      }, 'primary');
      actions.append(apply);
    }
    if (data.canExport) actions.append(button('일보 엑셀 저장', run(ctx, () =>
      ctx.api.download(manage + '/export/import/' + encodeURIComponent(data.token) + '.xlsx', 'SMOA-콜링-일보.xlsx'))));
    const errors = data.errors.map(e => h('li', { text: e.sheet + ' ' + e.row + '행 · ' + e.message }));
    const warnings = data.warnings.map(w => h('li', { text: w }));
    const figures = [
      ['전체', data.totalRows], ['등록 가능', data.validCount], ['중복', data.duplicateCount],
      ['미연결', data.unlinkedCount], ['오류', data.errorCount],
    ];
    clear(previewBox).append(...[
      h('h3', { text: '가져오기 미리보기' }),
      h('dl', { class: 'calling-preview-counts' }, figures.map(([label, count]) =>
        h('div', {}, h('dt', { text: label }), h('dd', { text: number(count) + '건' })))),
      errors.length ? h('div', { class: 'notice error' }, h('strong', { text: '확인이 필요한 행' }), h('ul', {}, errors)) : null,
      warnings.length ? h('div', { class: 'notice warn' }, h('strong', { text: '일보 표기와 상세 건수 확인' }), h('ul', {}, warnings)) : null,
      data.rows.length ? table([
        { key: 'personName', label: '대상자명' }, { key: 'introducer', label: '인도자' }, { key: 'districtName', label: '구역' },
        { key: 'caller', label: '콜링자' }, { key: 'date', label: '날짜' }, { key: 'time', label: '시간' },
        { key: 'roundLabel', label: '차수' }, { key: 'resultText', label: '결과' },
        { label: '특이사항', render: (r) => h('div', { class: 'calling-record-notes', text: r.notes || '' }) },
      ], data.rows) : null,
      data.validCount > data.rows.length ? h('p', { class: 'muted', text: '미리보기에는 처음 ' + number(data.rows.length) + '건이 표시됩니다.' }) : null,
      applyStatus,
      actions,
    ].filter(Boolean));
  }
  const form = h('form', { class: 'calling-import', onsubmit: async (event) => {
    event.preventDefault();
    if (previewButton.disabled) return;
    previewButton.disabled = true;
    clear(previewBox).append(notice('info', '콜링 입력 자료를 확인하고 있습니다.'));
    const current = [source, date, year, caller].filter(Boolean);
    current.forEach(el => { el.disabled = true; });
    try {
      const result = xlsx ? await uploadPreview(source.files[0], mode === 'migration')
        : await ctx.api.post(manage + '/import/report/preview', { text: source.value, date: date.value, year: year.value, caller: caller.value });
      renderPreview(result);
    } catch (error) { clear(previewBox).append(notice('error', errorMessage(error))); }
    finally {
      previewButton.disabled = false;
      current.forEach(el => { el.disabled = false; });
    }
  } },
  !xlsx ? h('div', { class: 'calling-field-grid' }, field('기본 날짜', date), field('기본 연도', year), field('기본 콜링자', caller)) : null,
  xlsx ? field('콜링 엑셀', source, 'XLSX 1MB, 최대 2,000행') : field('콜링 일보 원문', source),
  h('div', { class: 'actions calling-dialog-foot' }, button('닫기', () => form.closest('dialog').close(), 'ghost'), previewButton),
  previewBox);
  openEditor(host, title, form, source);
}

function statsPanel(summary) {
  const { totals, lag } = summary;
  const metrics = [
    ['전체 콜링', number(totals.count), '건', '대상자 ' + number(totals.targets) + '명 · 콜링자 ' +
      number(totals.callerCount) + '명', 'activity'],
    ['만픽', number(totals.successes), '건', '결과가 만픽으로 기록된 콜링', 'target'],
    ['만픽률', rate(totals.rate), '', '전체 콜링 중 만픽 비율', 'flow'],
    ['찾B 후 평균 만픽 소요일', lagDays(lag.average), '', '찾B일 확인 ' + number(lag.count) + '명', 'clock'],
  ];
  const metric = ([label, value, unit, foot, glyph]) => h('article', { class: 'panel calling-metric' },
    h('div', { class: 'calling-metric-head' }, h('span', { text: label }), icon(glyph)),
    h('strong', { class: 'calling-metric-value', text: value }, unit ? h('small', { text: unit }) : null),
    h('span', { class: 'calling-metric-foot', text: foot }));
  const byCaller = { key: 'caller', label: '콜링자' };
  const byHour = { label: '시간대', render: (row) => String(row.hour).padStart(2, '0') + ':00–' +
    String(row.hour + 1).padStart(2, '0') + ':00' };
  const breakdown = (label, cols, rows, emptyText = '조회 조건에 맞는 콜링 기록이 없습니다.') =>
    h('section', { class: 'panel calling-panel calling-breakdown', 'aria-label': label },
      h('div', { class: 'calling-panel-head' }, h('h2', { text: label })),
      callingTable([...cols, ...countColumns(1, '만픽')], rows, label, { emptyText }));
  const hourEmpty = summary.missingTime ? '시간이 기록된 콜링이 없습니다.' : undefined;
  const lagMetrics = [['평균 소요일', lag.average], ['중앙값', lag.median], ['80% 도달 추정', lag.p80]];
  const winners = summary.byRound.filter(r => r.count > 0).map(r => {
    const callers = summary.byCallerRound.filter(c => c.round === r.round);
    const best = Math.max(0, ...callers.map(c => c.successes));
    const names = callers.filter(c => c.successes === best).map(c => c.caller).join(' · ');
    return h('li', { class: 'calling-round-leader' }, h('span', { class: 'calling-round-label', text: r.roundLabel }),
      h('div', { class: 'calling-round-result' },
        h('strong', { class: best ? 'calling-round-winner' : 'muted', text: best ? names : '만픽 없음' }),
        h('span', { class: 'calling-round-count', text: best ? number(best) + '건' : '시도 ' + number(r.count) + '건' })));
  });
  const patterns = summary.patterns;
  const weekLabel = row => ['월', '화', '수', '목', '금', '토', '일'][row.period - 1] + '요일';
  const byAge = { key: 'age', label: '나이' };
  const ages = summary.ageOutcomes;
  return h('div', { class: 'calling-stats' },
    h('section', { class: 'calling-metrics', 'aria-label': '콜링 요약' }, metrics.map(metric)),
    ages ? h('section', { class: 'panel calling-panel calling-age-outcomes', 'aria-label': '선택 나이의 콜링 결과' },
      h('div', { class: 'calling-panel-head' }, h('h2', { text: '선택 나이의 콜링 결과' }),
        h('p', { class: 'muted', text: '콜링 관리에서 조회한 대상자를 한 명씩 세고, 조회 범위의 최신 결과만 집계합니다.' })),
      h('dl', { class: 'calling-age-summary' },
        h('div', {}, h('dt', { text: '전체 대상자 · 나이 조건 제외' }), h('dd', { text: number(ages.totalTargets) + '명' })),
        h('div', {}, h('dt', { text: ages.ageLabel + ' 대상자' }), h('dd', { text: number(ages.selectedTargets) + '명' })),
        h('div', {}, h('dt', { text: '전체 중 선택 나이 비중' }), h('dd', { text: rate(ages.share) }))),
      callingTable([{ key: 'result', label: '콜링 결과' },
        { label: '대상자 수', numeric: true, render: row => number(row.count) + '명' },
        { label: '선택 나이 내 비율', numeric: true, render: row => rate(row.rate) },
      ], ages.results, '선택 나이별 결과 분포'),
      h('p', { class: 'muted calling-age-basis', text: '비율: 선택 나이 대상자 기준 · 기간: 콜링일 기준 · 결과 조건은 최신 결과에 적용 · 나이 미상 ' + number(ages.unknownAge) + '명' })) : null,
    h('section', { class: 'panel calling-panel calling-round-panel', 'aria-labelledby': 'calling-round-leaders-title' },
      h('div', { class: 'calling-panel-head' }, h('h2', { id: 'calling-round-leaders-title', text: '차수별 최다 만픽 콜링자' })),
      winners.length ? h('ul', { class: 'calling-round-leaders', role: 'list', tabindex: 0, 'aria-labelledby': 'calling-round-leaders-title' }, winners)
        : h('p', { class: 'muted calling-round-empty', text: '선택한 기간에 콜링 기록이 없습니다.' })),
    patterns ? h('section', { class: 'calling-patterns' },
      h('p', { class: 'muted', text: '만픽률은 해당 조건의 만픽 건수를 콜링 시도 건수로 나눈 비율입니다. 같은 대상자의 재콜링도 한 건씩 셉니다.' }),
      h('div', { class: 'calling-breakdowns' },
        breakdown('나이·시간대별 만픽률', [byAge, { label: '시간대', render: r => r.period < 0 ? '시간 미입력' : r.period + '시' }], patterns.ageHours),
        breakdown('요일별 만픽률', [{ label: '요일', render: weekLabel }], patterns.weekdays),
        breakdown('나이·요일별 연결률', [byAge, { label: '요일', render: weekLabel }], patterns.ageWeekdays),
        breakdown('찾B 후 기간별 만픽률', [{ label: '찾B 이후', render: r => r.period ? r.period + '일 이내' : '당일' }], patterns.sinceFinding)),
      h('p', { class: 'muted', text: '나이를 확인할 수 없는 시도 ' + number(patterns.missingAge) + '건은 나이 미상으로 표시합니다. 찾B 후 기간별 집계는 해당 일수 이내의 모든 시도가 분모이며, 찾기일 미입력·역순 ' + number(patterns.missingFindingDate) + '건은 제외합니다.' })) : null,
    summary.missingTime ? notice('info', '시간 미입력 ' + number(summary.missingTime) + '건은 시간대별 집계에서 제외됩니다.') : null,
    h('div', { class: 'calling-breakdowns calling-breakdowns-three' },
      breakdown('시간대별 만픽', [byHour], summary.byHour, hourEmpty), breakdown('콜링자별 만픽', [byCaller], summary.byCaller),
      breakdown('차수별 만픽', [{ key: 'roundLabel', label: '차수' }], summary.byRound)),
    h('div', { class: 'calling-breakdowns' },
      breakdown('콜링자·시간대별 만픽', [byCaller, byHour], summary.byCallerHour, hourEmpty),
      breakdown('콜링자·차수별 만픽', [byCaller, { key: 'roundLabel', label: '차수' }], summary.byCallerRound)),
    h('section', { class: 'panel calling-panel calling-lag', 'aria-labelledby': 'calling-lag-title' },
      h('div', { class: 'calling-panel-head' },
        h('h2', { id: 'calling-lag-title', text: '찾B일부터 만픽 콜링까지' }),
        h('p', { class: 'muted', text: '조회 조건 내 대상자별 첫 만픽 콜링까지의 날짜 차이입니다. 80% 도달 추정은 관측된 만픽 대상자의 분포를 기준으로 계산합니다.' })),
      lag.count ? [
        h('dl', { class: 'calling-lag-metrics' }, lagMetrics.map(([label, value]) =>
          h('div', {}, h('dt', { text: label }), h('dd', { text: lagDays(value) })))),
        h('p', { class: 'muted calling-lag-count', text: '집계 대상 ' + number(lag.count) +
          '명' + (lag.missing ? ' · 날짜 확인 필요 ' + number(lag.missing) + '명' : '') }),
        callingTable([
          { label: '찾B 이후', render: (row) => row.days === 0 ? '당일' : number(row.days) + '일 이내' },
          { label: '누적 만픽 대상자', numeric: true, render: (row) => number(row.count) + '명' },
          { label: '관측 만픽 중 누적 비율', numeric: true, render: (row) => h('div', { class: 'calling-rate-cell calling-rate' },
            row.rate != null ? h('progress', { max: 100, value: row.rate, 'aria-hidden': 'true' }) : null, rate(row.rate)) },
        ], lag.within, '찾B 이후 누적 만픽 대상자'),
      ] : h('p', { class: 'muted calling-lag-count', text: lag.missing
        ? '찾B일과 콜링날짜를 확인할 만픽 대상자가 ' + number(lag.missing) + '명 있습니다.'
        : '소요일을 집계할 만픽 대상자가 없습니다.' })));
}

export async function mount(ctx) {
  if (!document.getElementById('calling-module-style')) {
    document.head.append(h('link', { id: 'calling-module-style', rel: 'stylesheet', href: '/assets/css/calling.css' }));
  }
  const stats = ctx.programId === 'callingStats';
  const apiRoot = '/api/programs/' + encodeURIComponent(ctx.programId);
  const options = await ctx.api.get(apiRoot + '/options');
  const results = h('div', { class: 'calling-results', 'aria-live': 'polite' });
  const formHost = h('div');
  const filters = buildFilters(ctx, options, stats, () => load());
  let committed = filters.query();
  const pageSizeKey = 'callingManage.records';
  let pageSize = readTablePageSize(pageSizeKey);
  let requestId = 0;
  const load = (...args) => preserveScrollPosition(ctx.container, () => loadData(...args));
  const loadData = async (offset = 0, reuse = false, retryParams, keepSizeFocus = false,
    focusPage = results.querySelector('.calling-history nav')?.contains(document.activeElement)) => {
    const currentRequest = ++requestId;
    const params = retryParams || (reuse ? committed : filters.query());
    if (exportResults) exportResults.disabled = true;
    results.setAttribute('aria-busy', 'true');
    clear(results).append(notice('info', '콜링 기록을 조회하고 있습니다.'));
    try {
      if (stats) {
        const summary = await ctx.api.get(apiRoot + '/summary?' + params);
        if (currentRequest !== requestId) return;
        committed = params;
        if (exportResults) exportResults.disabled = false;
        clear(results).append(statsPanel(summary));
        return;
      }
      const pageParams = new URLSearchParams(params);
      pageParams.set('offset', offset);
      pageParams.set('limit', pageSize);
      pageParams.set('includeSummary', 'true');
      const page = await ctx.api.get(apiRoot + '/page?' + pageParams);
      if (currentRequest !== requestId) return;
      const lastOffset = Math.max(0, Math.ceil(page.total / page.limit) - 1) * page.limit;
      if (offset > lastOffset) return load(lastOffset, reuse, params, keepSizeFocus, focusPage);
      committed = params;
      if (exportResults) exportResults.disabled = false;
      const grid = recordTable(ctx, page.items, options, formHost, refresh);
      grid.dataset.tablePaging = 'external';
      grid.id = 'calling-history-results';
      const sizeControl = tablePageSizeSelect(pageSizeKey, pageSize, (size) => {
        pageSize = size;
        void load(0, true, undefined, true);
      });
      const pager = tablePagination({ page: Math.floor(page.offset / page.limit) + 1, pages: Math.ceil(page.total / page.limit),
        label: '콜링 기록 페이지', controls: grid.id, onPage: (next) => load((next - 1) * page.limit, true) });
      clear(results).append(reportPanel(ctx, page.summary, params, formHost, options.today || seoulDay()),
        h('section', { class: 'panel calling-panel calling-history' },
          h('div', { class: 'calling-panel-head calling-report-head' },h('div',{class:'table-section-title'}, h('h2', { text: '콜링 기록' }),
            h('span', { class: 'table-title-count', role: 'status', text: number(page.total)+'건', 'aria-label':pageCount(page.offset,page.limit,page.total) })),
            h('div', { class: 'actions' }, sizeControl)),
          grid, pager));
      if (keepSizeFocus && document.activeElement === document.body) {
        sizeControl.querySelector('select').focus({ preventScroll: true });
      } else if (focusPage && document.activeElement === document.body) {
        (pager.querySelector('[aria-current="page"]') || sizeControl.querySelector('select')).focus({ preventScroll: true });
      }
    } catch (error) {
      if (currentRequest === requestId) {
        const retry = button('다시 조회', () => load(offset, reuse, params, keepSizeFocus, !stats));
        clear(results).append(notice('error', errorMessage(error)), h('div', { class: 'calling-retry' }, retry));
        if ((focusPage || keepSizeFocus) && document.activeElement === document.body) retry.focus({ preventScroll: true });
      }
    } finally {
      if (currentRequest === requestId) results.setAttribute('aria-busy', 'false');
    }
  };
  const refresh = async () => {
    const activeRequest = requestId;
    try {
      Object.assign(options, await ctx.api.get(apiRoot + '/options'));
      const current = filters.caller.value;
      const choices = current && !options.callers.includes(current) ? [...options.callers, current] : options.callers;
      clear(filters.caller).append(...select([...empty('전체 콜링자'), ...choices], current).children);
      filters.updateResults(options.recordedResults ?? options.results);
    } catch {
      ctx.toast('콜링자 선택 목록을 갱신하지 못했습니다.', 'warn');
    }
    if (requestId === activeRequest) await load(0, true);
  };
  const exportResults = ctx.permissions.export ? actionButton(stats ? '집계 엑셀' : '조회 결과 엑셀', 'download', run(ctx, () =>
    ctx.api.download(apiRoot + '/export/xlsx?' + committed, stats ? 'SMOA-콜링-현황.xlsx' : 'SMOA-콜링-기록.xlsx'))) : null;
  const actions = h('div', { class: 'actions calling-actions' },
    !stats && (ctx.permissions.write || ctx.permissions.export) ? actionButton('입력 양식', 'download', run(ctx, () =>
      ctx.api.download(manage + '/template.xlsx', 'SMOA-콜링-입력양식.xlsx'))) : null,
    ...(!stats && ctx.permissions.write ? [['report', '콜링 일보 가져오기'], ['normal', '엑셀 가져오기'], ['migration', 'MIG 엑셀 가져오기']]
      .map(([mode, title]) => actionButton(title, 'upload', () => importEditor(ctx, mode, formHost, refresh))) : []),
    exportResults,
    !stats && ctx.permissions.write ? actionButton('콜링 기록 추가', 'plus', () => formMaker(ctx, options, formHost, null, refresh), 'primary') : null);
  if (ctx.pageActions) ctx.pageActions.replaceChildren(...actions.children);
  ctx.container.append(h('div', { class: 'calling-module' }, ctx.pageActions ? null : actions, filters.form, formHost, results));
  await load();
}
