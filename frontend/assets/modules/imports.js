import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { programLinkAttrs } from '../js/app-route.js';
import { mountDailyWorkbooks } from './daily-workbooks.js';
import { useReportLayout } from './report-view.js';
import { matchesReport, reportFilters } from './report-file-filters.js';

const PC_TEMPLATES = [
  ['pc-organization', '지역·구역', '지역구역'], ['pc-member', '활동자 명부', '활동자명부'],
  ['pc-activity', '활동기록', '활동기록'], ['pc-finding', '찾기건', '찾기건'],
];
const WEB_TEMPLATES = [['clean-input', '일보 정리본', '일보정리본'], ['timed-input', '활동 기록', '활동기록-회차별']];

function permitted(ctx, id, capability = 'read') {
  const grant = ctx.me?.permissions?.[id];
  return grant?.access && grant.read && grant[capability] && ctx.me.menus?.some(menu => menu.programId === id);
}

function pageLink(id, label, query = {}, primary = false, glyph) {
  return h('a', { ...programLinkAttrs(id, query), class: primary ? 'btn primary' : 'btn' }, glyph && icon(glyph), label);
}

function button(label, click, primary = false, glyph) {
  return h('button', { type: 'button', class: primary ? 'btn primary' : 'btn', onclick: click }, glyph && icon(glyph), label);
}

function panel(title, description, ...contents) {
  return h('section', { class: 'panel file-panel' },
    h('header', { class: 'file-panel-head' }, h('h2', { text: title }), h('p', { text: description })),
    h('div', { class: 'file-panel-body' }, ...contents));
}

const actions = (...items) => h('div', { class: 'actions' }, ...items);

function dialog(ctx, title, fields, label, submitAction) {
  const status = h('div', { 'aria-live': 'polite' });
  const cancel = button('취소', () => box.close());
  const close = h('button', { class:'btn file-dialog-close', type:'button', 'aria-label':'닫기', onclick:()=>box.close() }, icon('close'));
  const submit = submitAction && h('button', { class: 'btn primary', type: 'submit' }, icon('check'), label);
  const form = h('form', { onsubmit: async event => {
    event.preventDefault();
    if (!submit || submit.disabled) return;
    clear(status);
    submit.disabled = cancel.disabled = close.disabled = true;
    try {
      await submitAction();
      box.close();
    } catch (error) {
      status.append(notice('error', errorMessage(error)));
    } finally {
      submit.disabled = cancel.disabled = close.disabled = false;
    }
  } }, h('header', { class: 'file-dialog-head' }, h('h2', { id: 'files-dialog-title', text: title }), close),
    h('div', { class: 'file-dialog-body' }, ...fields,status), h('footer', { class: 'file-dialog-foot' }, cancel, submit));
  const box = h('dialog', { class: 'file-dialog', 'aria-labelledby': 'files-dialog-title',
    onclose: () => box.remove(), oncancel: event => { if (submit?.disabled) event.preventDefault(); } }, form);
  ctx.container.append(box);
  box.showModal();
  box.querySelector('.file-dialog-body select, .file-dialog-body input, .file-dialog-body a')?.focus();
}

function chooseTemplate(ctx, available) {
  const choice = h('select');
  for (const [group, list] of [['PC 개별 입력 양식', PC_TEMPLATES], ['웹 가져오기 양식', WEB_TEMPLATES]]) {
    const options = list.filter(([id]) => available.has(id));
    if (options.length) choice.append(h('optgroup', { label: group },
      options.map(([id, label]) => h('option', { value: id, text: label }))));
  }
  if (available.has('pc-activity')) choice.value = 'pc-activity';
  const hint = h('p', { class: 'muted' });
  function describe() {
    hint.textContent = choice.value.startsWith('pc-')
      ? 'PC 프로그램의 개별 엑셀 입력에 사용하는 양식입니다. 웹에 반영할 파일은 웹 가져오기 양식을 선택하세요.'
      : '웹에서 엑셀 가져오기를 눌러 작성한 파일을 선택하고, 미리보기를 확인한 뒤 반영하세요.';
  }
  describe();
  choice.addEventListener('change', describe);
  dialog(ctx, '개별 엑셀 입력 양식', [field('입력할 데이터', choice), hint], '양식 저장', async () => {
    const id = choice.value;
    const name = [...PC_TEMPLATES, ...WEB_TEMPLATES].find(([key]) => key === id)[2];
    const base = ctx.programId === 'daily' ? '/api/programs/daily/export/templates/' : '/api/programs/reports/export/';
    await ctx.api.download(base + id + '.xlsx', 'SMOA-' + name + '-입력양식.xlsx');
  });
}

function availableReports(ctx) {
  const reports = [
    { label: '대상자 상세', program: 'people', endpoint: 'export/items.xlsx' },
    { label: '활동 상세', program: 'daily', endpoint: 'export/analysis.xlsx' },
    { label: '구역별 실적', program: 'regionData', endpoint: 'export' },
    { label: '구역별 단계 신규·보유', program: 'stages', endpoint: 'export/period.xlsx' },
    ...[['일별 활동', '일자별'], ['사람별 활동', '개인별'], ['반별 현황', '반별'], ['시간대별 활동', '시간대별']]
      .map(([label, dimension]) => ({ label, dimension, program: 'daily', endpoint: 'export/analysis.xlsx' })),
  ];
  return reports.filter(report => permitted(ctx, report.program, 'export'));
}

function chooseReport(ctx, reports, filters) {
  reports = reports.filter(report => matchesReport(report, filters));
  if (!reports.length) {
    dialog(ctx, '엑셀 보고서 만들기', [notice('info','선택한 조건을 함께 지원하는 출력 양식이 없습니다. 검색 조건을 조정해 주세요.')]);
    return;
  }
  const choice = select(reports.map(({ label }) => label), reports[0].label);
  const confirm = h('input', { type: 'checkbox', required: true });
  dialog(ctx, '엑셀 보고서 만들기', [field('출력 양식', choice),
    notice('info', (filters.from || '전체')+' ~ '+(filters.to || '전체')+' · 현재 검색 조건'),
    h('label', { class: 'file-check' }, confirm, '일반 엑셀은 암호화되지 않음을 확인했습니다.')], '엑셀 저장', async () => {
    const report = reports.find(item => item.label === choice.value);
    const params = new URLSearchParams();
    if (filters.from && filters.to && filters.from > filters.to) throw Error('종료일을 시작일 이후로 선택하세요.');
    if (filters.from) params.set(report.program === 'people' ? 'foundFrom' : 'from', filters.from);
    if (filters.to) params.set(report.program === 'people' ? 'foundTo' : 'to', filters.to);
    for (const key of ['q','status','classification2','className','employment']) {
      if (filters[key]) params.set(key,filters[key]);
    }
    if (report.program === 'regionData' && !filters.from && !filters.to) params.set('allPeriod','true');
    if (report.dimension) params.set('dimension', report.dimension);
    const query = params.size ? '?' + params.toString() : '';
    await ctx.api.download('/api/programs/' + report.program + '/' + report.endpoint + query, 'SMOA-' + report.label + '.xlsx');
  });
}

export async function mount(ctx) {
  if (!document.querySelector('link[href="/assets/css/desktop-imports.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/desktop-imports.css' }));
  }
  if (ctx.programId === 'daily') {
    if (ctx.permissions.export && ctx.pageActions) {
      const formats = new Set([...PC_TEMPLATES, ...WEB_TEMPLATES].map(([id]) => id));
      ctx.pageActions.append(button('활동·찾기 빈 양식', () => chooseTemplate(ctx, formats), true));
    }
    return mountDailyWorkbooks(ctx);
  }
  useReportLayout(ctx.container);
  const [entries, calendar] = await Promise.all([
    ctx.api.get('/api/programs/reports/templates'), ctx.api.get('/api/auth/calendar'),
  ]);
  const available = new Set(entries.map(({ id }) => id));
  const canTemplate = ctx.permissions.export && [...PC_TEMPLATES, ...WEB_TEMPLATES].some(([id]) => available.has(id));
  const canDaily = permitted(ctx, 'daily');
  const canImport = permitted(ctx, 'daily', 'write');
  const canTime = canImport && permitted(ctx, 'activities', 'write');
  const reports = ctx.permissions.export ? availableReports(ctx) : [];
  const picker = () => chooseTemplate(ctx, available);
  if (canTemplate && ctx.pageActions) ctx.pageActions.append(button('입력 템플릿', picker, true, 'download'));
  const filters = reportFilters(calendar,ctx);
  const cleanLink = () => pageLink('daily', '일보 정리본 가져오기', { import: 'clean' }, false, 'upload');
  const importPicker = () => dialog(ctx, '엑셀 가져오기', [
    h('p', { text: '가져올 파일의 종류를 선택하세요.' }), actions(cleanLink(),
      canTime ? pageLink('daily', '활동 기록 엑셀 가져오기', { import: 'activity' }, false, 'upload') : null),
  ]);
  const launch = panel('활동·찾기 일보 변환', '구역 일보를 붙여넣고 활동자, 찾기, 업데이트, 활동자보고를 엑셀로 저장합니다.',
    actions(canDaily ? pageLink('daily', '일보 변환 열기', {}, true) : null,
      canImport ? cleanLink() : null, canTemplate ? button('활동·찾기 빈 양식', picker) : null));
  const inputPanel = panel('데이터별 개별 엑셀 입력', '활동자 명부와 활동·찾기 기록을 각각 가져옵니다.',
    h('p', { class: 'muted', text: '활동자 명부를 먼저 등록한 뒤 활동기록과 찾기건을 별도 파일로 입력하세요.' }),
    actions(canTemplate ? button('입력 템플릿 받기', picker, true, 'download') : null,
      canImport ? button('엑셀 가져오기', importPicker, false, 'upload') : null),
    notice('info', '웹에서는 일보 정리본과 활동 기록 엑셀을 가져옵니다. 미리보기에서 오류와 변경 건수를 확인한 뒤 반영하세요.'));
  const exportPanel = panel('필요한 모양으로 내보내기', '선택한 기간과 조회 권한이 보고서에 적용됩니다.',
    h('p', { class: 'muted', text: '대상자 상세, 활동 상세, 구역별 실적 또는 일별·사람별·반별·시간대별 보고서를 선택하세요.' }),
    reports.length ? actions(button('엑셀 보고서 만들기', () => chooseReport(ctx, reports, filters.value()), true, 'download')) : null,
    notice('warn', '일반 엑셀 보고서는 암호화되지 않습니다.'));
  const share = panel('암호화 파일로 공유 · 백업', '데이터, 단계 설정, 목표, 사용자 항목, 이력 포함',
    h('p', { class: 'muted', text: 'PC 자료실의 암호화 공유 파일(.cddshare)은 데스크톱 SMOA에서 만들고 엽니다. 웹 자료는 계정에 배정된 권한으로 서버에서 조회합니다.' }));
  const dailyTotals = panel('입력된 구역 일계 대조', '같은 기간·구역 조건의 실적을 확인합니다.',
    h('p', { class: 'muted', text: '구역별 일보에서 구역과 기준일을 선택해 일일 신규 데이터와 주간·월간 실적을 확인하세요.' }),
    permitted(ctx, 'districtDailyReport') ? actions(pageLink('districtDailyReport', '구역별 일보 열기')) : null);
  ctx.container.append(h('div', { class: 'desktop-imports' }, reports.length ? filters.element : null, launch,
    h('div', { class: 'file-panel-grid' }, inputPanel, exportPanel, share, dailyTotals)));
}
