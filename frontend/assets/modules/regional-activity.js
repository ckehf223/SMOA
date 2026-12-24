import { confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { action, column, districtKey, input, saveRow } from './business-ui.js';
import { calendarPeriod, weekNavigation } from './report-view.js';
import { prepareReportGrid } from './report-grid.js';
import { icon } from '../js/icons.js';
import { preserveScrollPosition } from '../js/scroll-position.js';

const BASE = '/api/programs/regionalActivity';
const MODES = [['month', '월별'], ['day', '일자별'], ['range', '기간 조회']];
const STATUS = ['미기록', '적극적 활동자', '전도비 후원자', '소극적 활동자', '비활동자'];
const CODES = [1, 2, 3, 4];
const EMPTY = '해당하는 인원이 없습니다.';
const num = (value) => Number(value || 0).toLocaleString('ko-KR');
const people = (value) => num(value) + '명';
const codeLabel = (data, code) => data.statusLabels?.[code] || STATUS[Number(code)] || '미분류';
const rate = (value) => Number.isFinite(value) ? value.toFixed(1) + '%' : '—';
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const monthPattern = /^\d{4}-\d{2}$/;
const todayInKorea = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());

function validDate(value, month = false) {
  if (!(month ? monthPattern : dayPattern).test(value || '')) return '';
  const date = new Date(value + (month ? '-01' : '') + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : '';
}

function monthLabel(value) {
  if (!value) return '—';
  const [year, month] = value.split('-');
  return year + '년 ' + Number(month) + '월';
}

function shiftMonth(value, offset) {
  const date = new Date(value + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function statusTag(data, code) {
  const normalized = Number(code);
  const style = CODES.includes(normalized) ? normalized : 'missing';
  return h('span', { class: 'regional-state regional-state-' + style },
    CODES.includes(normalized) ? h('span', { 'aria-hidden': 'true', text: normalized }) : null,
    codeLabel(data, code == null ? 0 : code));
}

function recordCell(data, row) {
  return h('div', { class: 'regional-record-cell' },
    statusTag(data, row?.status),
    row ? h('small', { text: row.date || '날짜 없는 월별 기록' }) : null);
}

function pageButton(label, key, onClick, style = '') {
  const button = action(label, onClick, style);
  if (key) button.dataset.regionalControl = key;
  const glyph = { 'previous-month': 'back', 'next-month': 'chevron', import: 'upload', export: 'download' }[key];
  if (glyph) button.prepend(icon(glyph));
  return button;
}

function heading(title, description, aside = null) {
  return h('header', { class: 'regional-panel-head' },
    h('div', {}, h('h3', { text: title }), description ? h('p', { text: description }) : null), aside);
}

function panel(title, description, contents, aside = null, className = '') {
  return h('section', { class: 'panel regional-panel ' + className }, heading(title, description, aside), contents);
}

function countPill(value) {
  return h('span', { class: 'regional-pill', text: value });
}

function grid(title, columns, items, options = {}) {
  const wrap = table(columns, items, options.empty || '조회 조건에 맞는 활동기록이 없습니다.');
  wrap.classList.add('regional-grid');
  if (options.long) wrap.classList.add('regional-grid-long');
  if (options.flavor) wrap.classList.add('regional-grid-' + options.flavor);
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', title + ' 표');
  wrap.tabIndex = 0;
  if (items.length) {
    for (const row of wrap.querySelectorAll('tbody tr')) {
      const cell = row.cells[0];
      const label = h('th', { scope: 'row' }, ...cell.childNodes);
      cell.replaceWith(label);
    }
  }
  prepareReportGrid(wrap, title, columns);
  return wrap;
}

function delta(value, comparable, zeroText = '0명') {
  if (!comparable) return '—';
  if (value === 0) return zeroText;
  return h('strong', { class: 'regional-delta ' + (value > 0 ? 'positive' : 'negative'),
    text: (value > 0 ? '+' : '-') + people(Math.abs(value)) });
}

function fallbackTally(data) {
  const counts = data.countsByStatus || {};
  const active = [1, 2, 3].reduce((sum, code) => sum + Number(counts[code] || 0), 0);
  const inactive = Number(counts[4] || 0);
  const recorded = active + inactive;
  const unrecorded = Number(counts[0] || 0);
  return { active, inactive, recorded, unrecorded, counts, activeRate: recorded ? active * 100 / recorded : null,
    coverageRate: recorded + unrecorded ? recorded * 100 / (recorded + unrecorded) : null };
}

function monthlySummary(data, view, scope) {
  const current = data.current || fallbackTally(data), previous = data.previous || fallbackTally({});
  const currentMonth = monthLabel(view.month), previousMonth = monthLabel(data.previousMonth || shiftMonth(view.month, -1));
  const comparable = Boolean(current.recorded && previous.recorded);
  const fields = [['활동자', 'active'], ['비활동자', 'inactive'], ['기록 인원', 'recorded'], ['명부 미기록', 'unrecorded']];
  const cards = h('div', { class: 'regional-metrics' }, fields.map(([label, key]) =>
    h('article', { class: 'regional-metric' },
      h('h4', { text: label }),
      h('strong', { text: num(current[key]) }, h('small', { text: '명' })),
      h('p', {}, previous.recorded ? '전월 ' + people(previous[key]) : '전월 기록 없음',
        h('span', { class: 'regional-metric-change' }, comparable ? delta(current[key] - previous[key], true, '변동 없음') : '비교 불가')))));
  const note = h('div', { class: 'regional-note regional-rates' },
    h('span', {}, '기록 인원 중 활동자 ', h('strong', { text: rate(current.activeRate) })),
    h('span', {}, '현재 명부 기록률 ', h('strong', { text: rate(current.coverageRate) })),
    h('span', { text: '인원 증감에는 월별 기록 범위와 구역 이동이 반영됩니다. 전환은 두 달에 기록된 상태를 비교합니다.' }));
  const breakdown = grid('월별 활동 상태 비교', [
    column('label', '활동 상태', (code) => statusTag(data, code)),
    column('previous', previousMonth, (code) => previous.recorded ? people(previous.counts?.[code]) : '—'),
    column('current', currentMonth, (code) => h('strong', { text: current.recorded ? people(current.counts?.[code]) : '—' })),
    column('delta', '증감', (code) => delta(Number(current.counts?.[code] || 0) - Number(previous.counts?.[code] || 0), comparable)),
  ], CODES, { flavor: 'breakdown' });
  return panel('월별 활동 상태 비교', scope + ' · ' + previousMonth + '와 ' + currentMonth + ' 비교',
    [cards, note, breakdown], null, 'regional-summary');
}

function districtSummary(data, drill) {
  if (!data.districtSummaries?.length) return null;
  const title = '구역별 월간 활동 상태';
  const activeCount = (period) => period?.recorded ? people(period.active) : '—';
  return panel(title, '구역명을 눌러 같은 월의 구성원과 전환을 확인할 수 있습니다.',
    grid(title, [
      column('districtName', '구역', (row) => pageButton(row.districtName || '구역 이름 없음', '', () => drill(row), 'regional-link')),
      column('previous', '전월 활동자', (row) => activeCount(row.previous)),
      column('current', '조회월 활동자', (row) => h('strong', { text: activeCount(row.current) })),
      column('delta', '활동자 증감', (row) => delta((row.current?.active || 0) - (row.previous?.active || 0),
        Boolean(row.current?.recorded && row.previous?.recorded))),
      column('inactive', '조회월 비활동자', (row) => row.current?.recorded ? people(row.current.inactive) : '—'),
      column('unrecorded', '조회월 미기록', (row) => people(row.current?.unrecorded)),
    ], data.districtSummaries, { long: true, flavor: 'districts' }));
}

function transitionTable(data, title, rows) {
  if (!rows.length) return h('p', { class: 'regional-empty', text: EMPTY });
  const status = (row, key) => h('div', { class: 'regional-record-cell' }, statusTag(data, row[key]),
    row[key + 'Region'] ? h('small', { text: row[key + 'Region'] }) : null);
  return grid(title, [
    column('name', '이름'), column('from', '전월', (row) => status(row, 'from')),
    column('to', '조회월', (row) => status(row, 'to')),
  ], rows, { long: rows.length > 8, flavor: 'transitions' });
}

function transitions(data) {
  const changes = data.changes || [];
  const main = [
    ['활동으로 전환', '비활동자(4) → 활동자(1–3)', changes.filter((row) => row.direction === 'activated')],
    ['비활동으로 전환', '활동자(1–3) → 비활동자(4)', changes.filter((row) => row.direction === 'deactivated')],
  ];
  const other = [
    ['활동 유형 변경', changes.filter((row) => row.direction === 'changed')],
    ['기록상 구역 변경', data.transfers || []], ['이번 달 새로 기록', data.entered || []],
    ['전월 기록 · 이번 달 미기록', data.missing || []],
  ];
  return [
    h('div', { class: 'regional-transitions' }, main.map(([title, copy, rows]) =>
      panel(title, copy, transitionTable(data, title, rows), countPill(people(rows.length))))),
    h('details', { class: 'panel regional-panel regional-fold' }, h('summary', { text: '그 밖의 월별 변화' }),
      h('div', { class: 'regional-other-grid' }, other.map(([title, rows]) =>
        panel(title, '', transitionTable(data, title, rows), countPill(people(rows.length)))))),
  ];
}

function monthlyRoster(data, view, handlers) {
  const title = '구성원별 월별 기록';
  const rows = data.monthlyMembers || [];
  const columns = [
    column('name', '이름'),
    column('districtName', '구역', (row) => row.districtName || '구역 미입력'),
    column('previous', monthLabel(data.previousMonth || shiftMonth(view.month, -1)), (row) => recordCell(data, row.previousRecord)),
    column('current', monthLabel(view.month), (row) => recordCell(data, row.currentRecord)),
  ];
  if (handlers.canWrite) {
    columns.push(column('actions', '편집', (row) => {
      if (!row.editable) return '—';
      return row.currentRecord?.id ? handlers.editButton(row.currentRecord, '수정')
        : pageButton('조회일 선택', '', () => handlers.pickDay(row), 'small');
    }));
  }
  return panel(title, '각 월의 가장 최근 날짜 기록을 표시합니다. 날짜 기록이 없으면 기존 월별 기록을 사용합니다.',
    grid(title, columns, rows, { long: true, flavor: 'roster' }), countPill(people(rows.length)));
}

function undatedRoster(data, handlers) {
  const rows = data.undatedRecords || [];
  if (!rows.length) return null;
  const title = '날짜 없는 월별 기록';
  const columns = [
    column('memberName', '이름'),
    column('districtName', '구역', (row) => row.districtName || '구역 미입력'),
    column('status', '활동 상태', (row) => statusTag(data, row.status)),
  ];
  if (handlers.canWrite) columns.push(column('action', '편집', (row) => row.editable ? handlers.editButton(row, '수정') : '—'));
  return h('details', { class: 'panel regional-panel regional-fold' },
    h('summary', {}, title, countPill(people(rows.length))), grid(title, columns, rows, { long: true, flavor: 'roster' }));
}

function dailyHistory(data, view, seeDate) {
  const byDate = new Map();
  for (const row of data.dailyRecords || []) {
    if (!row.date || !CODES.includes(Number(row.status))) continue;
    const counts = byDate.get(row.date) || { date: row.date, active: 0, inactive: 0 };
    if (Number(row.status) === 4) counts.inactive++;
    else counts.active++;
    byDate.set(row.date, counts);
  }
  const rows = [...byDate.values()].sort((left, right) => right.date.localeCompare(left.date));
  const title = monthLabel(view.month) + ' 일자별 기록';
  return panel(title, '날짜를 누르면 그날 기록된 구성원을 볼 수 있습니다. 새 기록은 위의 조회일을 선택해 추가하세요.',
    grid(title, [
      column('date', '기록 날짜', (row) => pageButton(row.date + ' ›', '', () => seeDate(row.date), 'regional-link')),
      column('recorded', '기록 인원', (row) => people(row.active + row.inactive)),
      column('active', '활동자', (row) => people(row.active)), column('inactive', '비활동자', (row) => people(row.inactive)),
    ], rows, { long: true, flavor: 'daily', empty: '이 달의 날짜별 기록이 없습니다.' }), countPill(num(rows.length) + '일'));
}

function dailyRoster(data, view, handlers, returnToDays) {
  const rows = data.items || [];
  const recorded = rows.filter((row) => row.id && row.date === view.date);
  const available = handlers.canWrite ? rows.filter((row) => !row.id && row.editable && row.memberId) : [];
  const total = data.day || fallbackTally(data);
  const title = view.date + ' 구성원별 일자 기록';
  const columns = [
    column('memberName', '이름', (row) => row.memberName || '명부 미연결'),
    column('districtName', '구역', (row) => row.districtName || '구역 미입력'),
    column('status', '활동 상태', (row) => statusTag(data, row.status)),
  ];
  if (handlers.canWrite) columns.push(column('action', '편집', (row) => row.editable
    ? h('div', { class: 'regional-row-actions' }, handlers.editButton(row, '수정'), handlers.deleteButton(row)) : '—'));
  const add = available.length ? h('details', { class: 'panel regional-panel regional-fold' },
    h('summary', {}, '기록 추가', countPill(people(available.length))),
    grid('기록 추가', [
      column('memberName', '이름'), column('districtName', '구역'),
      column('action', '추가', (row) => handlers.editButton({ ...row, date: view.date }, '기록 추가')),
    ], available, { long: true, flavor: 'roster' })) : null;
  const headline = '기록 ' + people(recorded.length) + ' · 활동자 ' + people(total.active) + ' · 비활동자 ' + people(total.inactive);
  return [
    panel(title, headline, grid(title, columns, recorded, { long: true, flavor: 'roster', empty: '이 날짜에 기록된 구성원이 없습니다.' }),
      pageButton('‹ 일자 목록으로', 'day-list', returnToDays, 'small')),
    add,
  ];
}

function periodView(data, showReport) {
  const reports = [['전주 대비', data.weekly], ['전월 대비', data.monthly]].filter(([, report]) => report);
  const title = '구성원별 기간 활동기록';
  const summary = data.period || fallbackTally(data);
  const rows = (data.items || []).filter((row) => row.id && CODES.includes(Number(row.status)));
  const counts = h('div', { class: 'regional-note regional-rates' },
    CODES.map((code) => h('span', {}, codeLabel(data, code) + ' ', h('strong', { text: people(summary.counts?.[code]) }))),
    h('span', {}, '미기록 ', h('strong', { text: people(summary.unrecorded) })));
  return [
    reports.length ? panel('활동 집계 텍스트', '조회 종료일이 속하는 주와 월을 기준으로 비교합니다.',
      h('div', { class: 'regional-report-options' }, reports.map(([label, report]) => h('div', {},
        pageButton(label, '', () => showReport(label, report)), h('small', { text: report.from + ' ~ ' + report.to }))))) : null,
    panel(title, '기간 중 가장 낮은 활동 상태 번호를 구성원마다 한 번 집계합니다.',
      [counts, grid(title, [
        column('memberName', '이름', (row) => row.memberName || '명부 미연결'),
        column('districtName', '구역', (row) => row.districtName || '구역 미입력'),
        column('status', '기간 활동 상태', (row) => statusTag(data, row.status)),
        column('date', '해당 기록일', (row) => row.date || '—'),
      ], rows, { long: true, flavor: 'roster' })], countPill(people(rows.length) + ' 표시')),
  ];
}

function viewParams(view) {
  const params = new URLSearchParams();
  const mode = view.mode === 'day' && !view.date ? 'month' : view.mode;
  params.set('mode', mode);
  if (mode === 'month' || mode === 'day') {
    if (view.month) params.set('month', view.month);
    if (mode === 'day') params.set('date', view.date);
  } else {
    params.set('from', view.from);
    params.set('to', view.to);
    if (view.status) params.set('status', view.status);
  }
  if (view.scope) {
    const [regionCode, districtCode] = JSON.parse(view.scope);
    params.set('regionCode', regionCode);
    params.set('districtCode', districtCode);
  }
  return params;
}

function pickerField(label, control, children = null) {
  return children ? h('div', { class: 'regional-picker-field' },
    h('label', { for: control.id, class: 'field-label', text: label }), h('div', { class: 'regional-picker-controls' }, children))
    : field(label, control);
}

function showDialog(ctx, title, makeContents) {
  const dialog = h('dialog', { class: 'panel regional-dialog', 'aria-labelledby': 'regional-dialog-title',
    onclose: () => dialog.remove() }, h('h3', { id: 'regional-dialog-title', text: title }));
  const error = h('div', { class: 'regional-dialog-error', 'aria-live': 'polite' });
  const footer = h('div', { class: 'regional-dialog-actions' });
  const cancel = pageButton('닫기', '', () => dialog.close());
  footer.append(cancel);
  const controls = {
    dialog, footer, cancel,
    close: () => dialog.close(),
    async run(task) {
      if (dialog.dataset.pending) return;
      dialog.dataset.pending = '1';
      const enabled = [...dialog.querySelectorAll('button')].filter((button) => !button.disabled);
      enabled.forEach((button) => { button.disabled = true; });
      error.replaceChildren();
      try {
        await task();
      } catch (failure) {
        error.replaceChildren(notice('error', errorMessage(failure)));
      } finally {
        enabled.forEach((button) => { button.disabled = false; });
        delete dialog.dataset.pending;
      }
    },
  };
  dialog.addEventListener('cancel', (event) => { if (dialog.dataset.pending) event.preventDefault(); });
  dialog.append(makeContents(controls), error, footer);
  ctx.container.append(dialog);
  dialog.showModal();
  return controls;
}

function editRecord(ctx, data, view, row, refresh) {
  const editing = Boolean(row.id);
  const isUndated = editing && !row.date;
  const recordDate = row.date || view.date || '';
  const title = editing && isUndated ? '월별 활동 상태 편집' : editing ? '일자별 활동 상태 편집' : '일자별 활동 상태 기록';
  showDialog(ctx, title, (modal) => {
    modal.cancel.textContent = '취소';
    const date = !editing && !recordDate ? input('date', data.today, { type: 'date', required: true }) : null;
    const status = select([['', '상태 선택'], ...CODES.map((code) => [code, code + ' · ' + codeLabel(data, code)])],
      row.status || '', { name: 'status', required: true });
    const form = h('form', { id: 'regional-editor-form', class: 'regional-editor-form', onsubmit: (event) => {
      event.preventDefault();
      void modal.run(async () => {
        const payload = { status: Number(status.value) };
        if (!editing) Object.assign(payload, { memberId: row.memberId, date: recordDate || date.value });
        await saveRow(ctx, BASE + '/data/items', row, payload);
        modal.close();
        ctx.toast('활동 상태를 저장했습니다.', 'ok');
        await refresh();
      });
    } },
    h('p', { class: 'muted', text: [row.memberName || row.name || '구성원', row.districtName, recordDate || monthLabel(view.month)].filter(Boolean).join(' · ') }),
    date ? field('활동일', date) : null, field('활동 상태', status));
    if (editing) {
      const removeText = isUndated ? '이 달 기록 지우기' : '이 날짜 기록 지우기';
      modal.footer.prepend(pageButton(removeText, '', () => {
        if (!confirmAction(removeText + '를 진행할까요?')) return;
        void modal.run(async () => {
          await ctx.api.del(BASE + '/data/items/' + encodeURIComponent(row.id) + '?version=' + encodeURIComponent(row.version));
          modal.close();
          ctx.toast('활동 상태 기록을 지웠습니다.', 'ok');
          await refresh();
        });
      }, 'danger'));
    }
    modal.footer.append(h('button', { class: 'btn primary', type: 'submit', form: form.id, text: '저장' }));
    return form;
  });
}

export function ruleEditor(ctx, refresh) {
  showDialog(ctx, '활동자 제외·이름 통합', (modal) => {
    const fields = h('div', { class: 'regional-rule-fields' }, notice('info', '설정을 불러오는 중입니다.'));
    const url = BASE + '/data/roster-rules';
    queueMicrotask(() => modal.run(async () => {
      const data = await ctx.api.get(url);
      const rules = [
        ['제외할 활동자', '구역|이름', data.excludedText],
        ['이름 통합', '구역|이전 이름|현재 이름', data.aliasesText],
      ];
      const inputs = rules.map((rule) => h('textarea', { value: rule[2] || '', rows: 5, maxlength: 20000, readOnly: !data.writable, spellcheck: false }));
      fields.replaceChildren(h('p', { class: 'muted', text: '지역활동기록에 적용할 제외·이름 통합 규칙을 지정합니다.' }),
        h('div', { class: 'regional-rule-grid' }, rules.map(([label, format], index) => {
          const picker = h('input', { type: 'file', accept: '.txt,.tsv,text/plain,text/tab-separated-values', onchange: async () => {
            const file = picker.files[0];
            if (file) {
              await modal.run(async () => {
                if (file.size > 100000) throw new Error('텍스트 파일의 크기를 확인해 주세요.');
                inputs[index].value = await file.text();
              });
              picker.value = '';
            }
          } });
          return h('section', {}, field(label, inputs[index], '한 줄에 ' + format + ' 형식으로 입력하세요.'),
            data.writable ? field(label + ' 파일 불러오기', picker) : null);
        })));
      if (!data.writable) return;
      modal.footer.append(pageButton('활동자 설정 저장', '', () => modal.run(async () => {
        await ctx.api.put(url, { excludedText: inputs[0].value, aliasesText: inputs[1].value, revision: data.revision });
        modal.close();
        ctx.toast('활동자 설정을 저장했습니다.', 'ok');
        await refresh();
      }), 'primary'));
    }));
    return fields;
  });
}

function showReport(ctx, label, report) {
  const summary = label + ' 활동 집계';
  showDialog(ctx, summary, (modal) => {
    const textarea = h('textarea', { readonly: true, rows: 16, spellcheck: false, value: report.text || '' });
    modal.footer.append(pageButton('텍스트 복사', '', () => modal.run(async () => {
      try {
        await navigator.clipboard.writeText(textarea.value);
        ctx.toast('활동 집계 텍스트를 복사했습니다.', 'ok');
      } catch {
        textarea.focus();
        textarea.select();
        throw new Error('텍스트를 선택했습니다. 복사 키를 눌러 주세요.');
      }
    }), 'primary'));
    return h('div', { class: 'regional-report-preview' },
      h('p', { class: 'muted', text: report.from + ' ~ ' + report.to }), field('집계 텍스트', textarea));
  });
}

function importFile(ctx, data, view, file, refresh) {
  showDialog(ctx, '지역활동기록 가져오기 미리보기', (modal) => {
    const results = h('div', { class: 'regional-import-preview' }, notice('info', '엑셀 내용을 확인하는 중입니다.'));
    const body = new FormData();
    body.set('file', file);
    body.set('month', view.month);
    if (view.scope) {
      const [regionCode, districtCode] = JSON.parse(view.scope);
      body.set('regionCode', regionCode);
      body.set('districtCode', districtCode);
    }
    queueMicrotask(() => modal.run(async () => {
      const preview = await ctx.api.post(BASE + '/import/preview', body);
      const errors = preview.errors || [];
      const rows = preview.rows || [];
      const labels = { insert: '신규', replace: '변경', unchanged: '중복' };
      const edited = rows.filter((row) => row.action !== 'unchanged');
      results.replaceChildren(
        h('p', { class: 'muted', text: file.name + ' · ' + num(preview.total) + '행 확인' }),
        h('div', { class: 'regional-note regional-rates' },
          h('span', {}, '신규 ', h('strong', { text: num(preview.insert) })),
          h('span', {}, '변경 ', h('strong', { text: num(preview.replace) })),
          h('span', {}, '중복 ', h('strong', { text: num(preview.unchanged) })),
          h('span', {}, '오류 ', h('strong', { text: num(errors.length) }))),
        errors.length ? h('ul', { class: 'regional-import-errors' }, errors.map((entry) =>
          h('li', { text: (entry.row ? entry.row + '행 · ' : '') + entry.message }))) : null,
        edited.length ? grid('엑셀 가져오기 미리보기', [
          column('row', '행'), column('name', '이름'), column('district', '구역'),
          column('date', '기록일', (row) => row.date || monthLabel(row.month || view.month)),
          column('status', '적용할 상태', (row) => statusTag(data, row.status)),
          column('action', '결과', (row) => labels[row.action] || '—'),
        ], edited, { long: true, flavor: 'preview' }) : null);
      if (!preview.canApply || !preview.token) return;
      modal.footer.append(pageButton('기록 적용', '', () => modal.run(async () => {
        const result = await ctx.api.post(BASE + '/import/apply', { token: preview.token });
        modal.close();
        ctx.toast('신규 ' + num(result.inserted) + '건 · 변경 ' + num(result.replaced) + '건을 반영했습니다.', 'ok');
        await refresh();
      }), 'primary'));
    }));
    return results;
  });
}

export async function mount(ctx) {
  const root = ctx.container;
  if (!document.getElementById('regional-activity-style')) {
    document.head.append(h('link', { id: 'regional-activity-style', rel: 'stylesheet', href: '/assets/css/regional-activity.css' }));
  }
  root.classList.add('regional-page');
  const filters = h('section', { class: 'panel regional-filters', 'aria-label': '지역활동기록 조회 조건' });
  const message = h('div', { class: 'regional-query-message', 'aria-live': 'polite' });
  const result = h('div', { class: 'regional-result' });
  root.replaceChildren(filters, message, result);
  const canWrite = Boolean(ctx.permissions?.write);
  const canViewRules = ctx.me?.dataScope?.type === 'ALL';
  const initial = ctx.initialQuery?.size ? ctx.initialQuery : new URLSearchParams(ctx.viewState?.get('regional.filters', {}));
  const calendar = await ctx.api.get('/api/auth/calendar').catch(() => ({ weekStart: 0 }));
  const defaultDay = todayInKorea();
  let state = {
    mode: MODES.some(([key]) => key === initial?.get('mode')) ? initial.get('mode') : 'month',
    month: validDate(initial?.get('month'), true) || defaultDay.slice(0, 7),
    date: validDate(initial?.get('date')), from: validDate(initial?.get('from')), to: validDate(initial?.get('to')),
    status: /^[1-4]$/.test(initial?.get('status') || '') ? initial.get('status') : '',
    scope: '',
  };
  const regionCode = initial?.get('regionCode'), districtCode = initial?.get('districtCode');
  const permission = ctx.me?.dataScope;
  if (regionCode && districtCode && (permission?.type !== 'ORG' ||
      permission.districts?.some(item => item.regionCode === regionCode && item.districtCode === districtCode))) {
    state.scope = districtKey({ regionCode, districtCode });
  }
  if (state.date && !initial?.has('month')) state.month = state.date.slice(0, 7);

  let pending = 0;
  let snapshot;
  let busy = false;

  function redraw(keepLayout) {
    const grids = new Map();
    const expanded = new Set();
    const foldKey = (dialog) => dialog.querySelector('summary')?.firstChild?.textContent;
    if (keepLayout) {
      for (const grid of result.querySelectorAll('.regional-grid')) {
        grids.set(grid.getAttribute('aria-label'), [grid.scrollLeft, grid.scrollTop]);
      }
      for (const fold of result.querySelectorAll('details[open]')) expanded.add(foldKey(fold));
    }
    render();
    if (!keepLayout) return;
    for (const fold of result.querySelectorAll('details')) fold.open = expanded.has(foldKey(fold));
    for (const grid of result.querySelectorAll('.regional-grid')) {
      const position = grids.get(grid.getAttribute('aria-label'));
      if (position) grid.scrollTo(...position);
    }
  }

  function visit(next, focus = '', openDate = false, keepLayout = false) {
    const operation = () => loadView(next, focus, openDate, keepLayout);
    return next.mode === state.mode ? preserveScrollPosition(root, operation) : operation();
  }

  async function loadView(next, focus, openDate, keepLayout) {
    const request = ++pending;
    busy = true;
    result.setAttribute('aria-busy', 'true');
    message.replaceChildren(notice('info', '활동기록을 불러오는 중입니다.'));
    try {
      const params = viewParams(next);
      const data = await ctx.api.get(BASE + '/data/list?' + params);
      if (request !== pending || !root.isConnected) return;
      snapshot = data;
      state = { ...next, month: data.month || next.month || data.today.slice(0, 7) };
      ctx.viewState?.set('regional.filters', {
        ...Object.fromEntries(viewParams(state)), mode:state.mode, month:state.month,
        date:state.date, from:state.from, to:state.to, status:state.status,
      });
      redraw(keepLayout);
      message.replaceChildren();
      if (focus) {
        requestAnimationFrame(() => {
          if (request !== pending || !root.isConnected) return;
          const target = filters.querySelector('[data-regional-control="' + focus + '"]');
          const region = target?.closest('.field, .regional-picker-field');
          const trigger = region?.querySelector('.smoa-date-trigger');
          if (openDate) trigger?.click();
          else if (trigger) region.querySelector('.smoa-date-text')?.focus({ preventScroll: true });
          else target?.focus({ preventScroll: true });
        });
      }
    } catch (error) {
      if (request !== pending || !root.isConnected) return;
      if (snapshot) redraw(true);
      message.replaceChildren(notice('error', errorMessage(error)),
        pageButton('다시 조회', '', () => visit(next, focus), 'small'));
    } finally {
      if (request === pending) {
        busy = false;
        result.removeAttribute('aria-busy');
      }
    }
  }

  const refresh = () => visit({ ...state }, '', false, true);
  const selectDay = (date, focus = '') => visit({ ...state, mode: 'day', date,
    month: date ? date.slice(0, 7) : state.month }, focus);
  const applyDistrict = (district, focus) => visit({ ...state, scope: district ? districtKey(district) : '' }, focus);

  async function pickMode(mode, key) {
    if (mode === state.mode) return;
    const next = { ...state, mode, date: '' };
    if (mode === 'range' && (!next.from || !next.to)) {
      const { weekStart } = await calendar;
      const [from, to] = calendarPeriod('week', weekStart ?? 0, snapshot.today);
      next.from = from;
      next.to = to;
    }
    await visit(next, key);
  }

  function download() {
    if (busy) return;
    const params = viewParams(state);
    if (state.mode === 'day' && !state.date) {
      params.set('mode', 'all');
      params.delete('month');
      const [from, to] = calendarPeriod('month', 0, state.month + '-01');
      params.set('from', from);
      params.set('to', to);
    }
    ctx.api.download(BASE + '/export?' + params, '지역활동기록.xlsx')
      .catch((error) => ctx.toast(errorMessage(error), 'error'));
  }

  function render() {
    const view = state, data = snapshot;
    const districts = data.districts || [];
    const district = districts.find((row) => districtKey(row) === view.scope);
    const labels = new Map();
    for (const item of districts) labels.set(item.districtName, (labels.get(item.districtName) || 0) + 1);
    const scopeLabel = (item) => labels.get(item.districtName) > 1
      ? [item.regionName, item.districtName].filter(Boolean).join(' / ')
      : item.districtName || '구역 이름 없음';
    const scope = select([['', '전체 구역'], ...districts.map((item) => [districtKey(item), scopeLabel(item)])], district ? view.scope : '',
      { name: 'scope', 'data-regional-control': 'scope' });
    const modeButtons = MODES.map(([key, label]) => {
      const button = pageButton(label, 'mode-' + key, () => pickMode(key, 'mode-' + key), key === view.mode ? 'primary' : '');
      button.setAttribute('aria-pressed', String(key === view.mode));
      return button;
    });
    const tools = h('div', { class: 'regional-tools' },
      canViewRules ? pageButton('활동자 제외·이름 통합', 'rules', () => ruleEditor(ctx, refresh), 'small') : null,
      ctx.permissions?.export ? pageButton('엑셀 내보내기', 'export', download, 'small') : null);
    const bar = h('div', { class: 'regional-mode-bar' },
      h('div', { class: 'regional-mode-switch', role: 'group', 'aria-label': '조회 방식' }, modeButtons), tools);
    filters.dataset.mode = view.mode;
    if (view.mode === 'range') {
      const from = input('from', view.from, { type: 'date', required: true, 'data-regional-control': 'from' });
      const to = input('to', view.to, { type: 'date', required: true, 'data-regional-control': 'to' });
      const status = select([['', '전체 상태'], ...CODES.map((code) => [code, codeLabel(data, code)])], view.status,
        { name: 'status', 'data-regional-control': 'status' });
      const form = h('form', { class: 'regional-filter-row', onsubmit: (event) => {
        event.preventDefault();
        to.setCustomValidity('');
        if (from.value > to.value) {
          to.setCustomValidity('종료일은 시작일과 같거나 이후여야 합니다.');
          to.reportValidity();
          to.setCustomValidity('');
          return;
        }
        void visit({ ...view, from: from.value, to: to.value, scope: scope.value, status: status.value },
          document.activeElement?.closest('.field')?.querySelector('[data-regional-control]')?.dataset.regionalControl || 'range-submit');
      } },
      field('시작일', from), field('종료일', to), field('구역', scope), field('활동 상태', status),
      h('button', { class: 'btn primary', type: 'submit', text: '조회', 'data-regional-control': 'range-submit' }),
      h('div', { class: 'actions', 'aria-label': '빠른 기간 선택' },
        ...weekNavigation(from, to, calendar),
        ...[['week', '금주'], ['month', '금월'], ['yesterday','어제'], ['today', '오늘']].map(([kind, label]) =>
          pageButton(label, '', () => {
            [from.value, to.value] = calendarPeriod(kind, calendar.weekStart, data.today);
            for(const control of [from,to])control.dispatchEvent(new Event('input',{bubbles:true}));
            form.requestSubmit();
          }, 'small'))));
      form.addEventListener('change', () => form.requestSubmit());
      filters.replaceChildren(bar, form);
      result.replaceChildren(...periodView(data, (label, report) => showReport(ctx, label, report)).filter(Boolean));
      return;
    }

    const month = input('month', view.month, { type: 'month', id: 'regional-month', 'aria-label': '조회월', 'data-regional-control': 'month' });
    const setMonth = (value, key) => { if (validDate(value, true)) void visit({ ...view, date: '', month: value }, key); };
    month.addEventListener('change', () => {
      if (month.value) setMonth(month.value, 'month');
      else month.value = view.month;
    });
    const monthFields = pickerField('조회월', month, [
      pageButton('', 'previous-month', () => setMonth(shiftMonth(view.month, -1), 'previous-month'), 'regional-month-step'),
      month, pageButton('', 'next-month', () => setMonth(shiftMonth(view.month, 1), 'next-month'), 'regional-month-step'),
    ]);
    monthFields.querySelector('[data-regional-control="previous-month"]').setAttribute('aria-label', '이전 달');
    monthFields.querySelector('[data-regional-control="next-month"]').setAttribute('aria-label', '다음 달');
    const day = input('date', view.date, { type: 'date', 'data-regional-control': 'date' });
    day.addEventListener('change', () => selectDay(day.value, 'date'));
    scope.addEventListener('change', () => applyDistrict(districts.find((row) => districtKey(row) === scope.value), 'scope'));
    const uploader = h('input', { type: 'file', hidden: true, tabindex: -1, accept: '.xlsx,.xls',
      onchange: () => {
        const file = uploader.files[0];
        if (file) importFile(ctx, data, view, file, refresh);
        uploader.value = '';
      } });
    const importButton = canWrite ? h('div', { class: 'regional-import-control' }, uploader,
      pageButton('엑셀 불러오기', 'import', () => uploader.click(), 'primary')) : null;
    filters.replaceChildren(bar, h('div', { class: 'regional-filter-row' }, monthFields,
      view.mode === 'day' ? field('조회일', day) : null, field('구역', scope), importButton),
    canWrite ? h('p', { class: 'regional-note', text: '엑셀의 날짜·이름·활동종류(활동여부) 열을 읽습니다. 활동종류는 1~4를 입력하고, 구역은 구성원 명부를 따릅니다. 이전 양식의 종료시간 열도 사용할 수 있습니다. 날짜 열이 없으면 조회월을 적용합니다.' }) : null);
    const handlers = { canWrite,
      editButton: (row, label) => {
        const button = pageButton(label, '', () => editRecord(ctx, data, view, row, refresh), 'small');
        button.setAttribute('aria-label', (row.memberName || row.name || '구성원') + ' ' + label);
        return button;
      },
      deleteButton: (row) => {
        const button = pageButton('삭제', '', async () => {
          if (!confirmAction('이 날짜의 활동 상태 기록을 지울까요?')) return;
          button.disabled = true;
          try {
            await ctx.api.del(BASE + '/data/items/' + encodeURIComponent(row.id) + '?version=' + encodeURIComponent(row.version));
            ctx.toast('활동 상태 기록을 지웠습니다.', 'ok');
            await refresh();
          } catch (error) {
            ctx.toast(errorMessage(error), 'error');
            button.disabled = false;
          }
        }, 'small danger');
        button.setAttribute('aria-label', (row.memberName || '구성원') + ' 기록 삭제');
        return button;
      },
      pickDay: () => visit({ ...view, mode: 'day', date: '' }, 'date', true),
    };
    if (view.mode === 'day') {
      result.replaceChildren(...(view.date ? dailyRoster(data, view, handlers, () => selectDay('', 'date'))
        : [dailyHistory(data, view, (date) => selectDay(date))]).filter(Boolean));
      return;
    }

    result.replaceChildren(
      ...[monthlySummary(data, view, district ? scopeLabel(district) : '전체 지역'),
        !district ? districtSummary(data, (row) => applyDistrict(row, 'scope')) : null,
        ...transitions(data), monthlyRoster(data, view, handlers), undatedRoster(data, handlers)].filter(Boolean));
  }

  if (state.mode === 'range' && (!state.from || !state.to)) {
    const { weekStart } = await calendar;
    [state.from, state.to] = calendarPeriod('week', weekStart ?? 0, defaultDay);
  }
  await visit(state);
}
