import { field, h, select, table } from '../js/ui.js';
import { action, anyText, column, districtKey, districtSelect, editor, input, mountData, saveRow, section } from './business-ui.js';
import { mobileRecordList } from './mobile-record-list.js';
import { icon } from '../js/icons.js';
import { shiftDay } from '../js/date-picker.js';

const active = (row) => row.useInd === 'Y' || row.active === true;
const keyword = (value, placeholder) => field('검색', input('q', value, { type: 'search', placeholder }));
const membersFormat = new Intl.NumberFormat('ko-KR');
const isoDate = (value) => String(value || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const seoulToday = () => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date());
const codeMap = (data, group) => new Map((data.memberCodes || []).filter((row) => row.groupCode === group)
  .map((row) => [row.code, row.name]));

function directoryChoice(ctx, fieldName, value, selected, glyph, label, detail, linkedValues = {}) {
  const button = h('button', { type: 'button', class: 'directory-choice', 'aria-pressed': String(selected) },
    icon(glyph), h('span', {}, h('strong', { text: label }), detail ? h('small', { text: detail }) : null));
  button.addEventListener('click', () => {
    const control = ctx.container.querySelector('.business-filters form')?.elements.namedItem(fieldName);
    if (!control || control.disabled) return;
    control.value = value;
    Object.entries(linkedValues).forEach(([name, next]) => {
      const linked = control.form.elements.namedItem(name);
      if (linked) linked.value = next;
    });
    control.focus({ preventScroll: true });
    control.form.requestSubmit();
  });
  return button;
}

function organizationTree(ctx, data, values) {
  const selected = districtKey(values);
  const tree = h('nav', { class: 'directory-tree panel', 'aria-label': '조직 구조' },
    h('h3', { text: '조직 구조' }),
    directoryChoice(ctx, 'regionFilter', '', !selected && !values.regionFilter, 'grid', '전체 조직', null, { scope: '' }));
  for (const region of data.regions) {
    const districts = data.districts.filter((row) => row.regionCode === region.regionCode);
    tree.append(h('details', { open: true },
      h('summary', {}, icon('chevron'), h('span', {}, h('strong', { text: region.name }),
        h('small', { text: `${region.regionCode} · ${districts.length}개 구역` }))),
      h('div', { class: 'directory-branches' },
        directoryChoice(ctx, 'regionFilter', region.regionCode, !selected && values.regionFilter === region.regionCode,
          'grid', region.name + ' 전체', null, { scope: '' }), districts.map((row) =>
        directoryChoice(ctx, 'scope', districtKey(row), selected === districtKey(row), 'flow',
          row.districtName, row.districtCode, { regionFilter: row.regionCode })))));
  }
  return tree;
}

function codeField(name, label, options, value = '') {
  if (!options.size) return field(label, input(name, value, { maxlength: 60 }));
  const choices = [['', '미지정'], ...options];
  if (value && !options.has(value)) choices.push([value, value + ' (기존 값)']);
  return field(label, select(choices, value, { name }));
}

function organization(ctx) {
  const endpoint = '/api/programs/organization/data/members';
  const saved = ctx.viewState?.get('business.filters');
  if (saved) {
    delete saved.use;
    ctx.viewState.set('business.filters', { ...saved, asOf: isoDate(saved.asOf) || seoulToday() });
  }
  return mountData(ctx, {
    clientKeys: ['use'],
    defaults: { get asOf() { return seoulToday(); } },
    xlsx: 'organization.xlsx', exportHost: ctx.pageActions,
    fields: (data, values) => {
      const region = select([['', '전체 지역'], ...data.regions.map(row => [row.regionCode, row.name])], values.regionFilter || '',
        { name: 'regionFilter' });
      const district = districtSelect(data.districts, 'scope', districtKey(values));
      region.addEventListener('change', () => { district.value = ''; });
      district.addEventListener('change', () => { if (district.value) [region.value] = JSON.parse(district.value); });
      return [field('지역', region), field('구역', district),
        field('기준일', input('asOf', values.asOf || seoulToday(), { type: 'date', required: true })),
        keyword(values.q, '이름, 구역, 반'),
      ];
    },
    render(data, values, context, refresh) {
      const canWrite = context.permissions?.write;
      const classes = codeMap(data, 'PS02');
      const titles = codeMap(data, 'PS01');
      const jobLabels = codeMap(data, 'PS03');
      const occupations = new Map([...jobLabels].filter(([, label]) => ['전일자', '반일자', '직장인'].includes(label)));
      const open = (row = {}, addPeriod = false) => {
        const textField = (label, name, maxlength = 60, required = false) =>
          field(label, input(name, row[name], { maxlength, required }));
        const job = row.job && row.job !== '0' ? row.job : '';
        const jobs = [['', '미입력'], ...occupations];
        if (job && !occupations.has(job)) jobs.push([job, (jobLabels.get(job) || job) + ' (기존 값)']);
        const originalDate = isoDate(row.effectiveFrom);
        const start = input('effectiveFrom', addPeriod ? '' : originalDate || values.asOf || seoulToday(),
          { type: 'date', min: addPeriod ? shiftDay(originalDate, 1) : '1000-01-01', max: '9999-12-31', required: true });
        const end = input('effectiveTo', addPeriod ? '9999-12-31' : isoDate(row.effectiveTo) || '9999-12-31',
          { type: 'date', min: '1000-01-01', max: '9999-12-31', required: true });
        const destination = districtSelect(data.districts, 'scope', districtKey(row.id ? row : values), '미소속');
        destination.addEventListener('change', () => {
          const asOf = values.asOf || seoulToday();
          if (!addPeriod && row.id && districtKey(row) !== destination.value && start.value === originalDate && originalDate < asOf) {
            start.value = asOf;
            if (end.value < start.value) end.value = '9999-12-31';
          }
        });
        editor(context, addPeriod ? '소속 기간 추가' : row.id ? '구성원 편집' : '구성원 등록', [
          textField('이름', 'name', 60, true), textField('관리 코드', 'code', 80),
          field('사용 시작일', start, addPeriod ? '기존 기간과 겹치면 기존 종료일이 새 시작일 전날로 바뀝니다.' : ''),
          field('사용 종료일', end, '종료일 당일까지 명부에 표시됩니다.'),
          field('구역', destination),
          codeField('className', '반', classes, row.className),
          codeField('title', '직책', titles, row.title),
          field('직업구분', select(jobs, job, { name: 'job' })),
        ], body => saveRow(context, endpoint, row, { ...body, addPeriod, originalEffectiveFrom: originalDate || null }),
        refresh, { framed: true });
      };
      const members = data.members;
      const roster = mobileRecordList(table([
        column('name', '이름'),
        ...(canWrite ? [column('actions', '관리', row => h('div', { class: 'actions' },
          action('편집', () => open(row), 'small'),
          action('기간 추가', () => open(row, true), 'small')))] : []),
        column('effectiveFrom', '사용 시작일', row => isoDate(row.effectiveFrom)),
        column('effectiveTo', '사용 종료일', row => isoDate(row.effectiveTo)),
        column('districtName', '소속', (row) => [row.regionName, row.districtName].filter(Boolean).join(' / ') || '미소속'),
        column('className', '반', (row) => classes.get(row.className) || row.className),
        column('title', '직책', (row) => titles.get(row.title) || row.title),
        column('job', '직업구분', (row) => jobLabels.get(row.job) || '미입력'),
      ], members, '기준일에 해당하는 구성원이 없습니다.'), 0);
      const selected = data.districts.find((row) => districtKey(row) === districtKey(values));
      const selectedRegion = data.regions.find(row => row.regionCode === values.regionFilter);
      const register = canWrite ? action('구성원 등록', () => open(), 'primary') : null;
      register?.prepend(icon('plus'));
      const memberPanel = h('section', { class: 'panel organization-roster' },
          h('header', { class: 'organization-roster-head' },
            h('div', {}, h('h3', { text: '구성원 명부' }),
              h('p', { class: 'muted', text: `${values.asOf || seoulToday()} 기준 · ${membersFormat.format(members.length)}명` })),
            register), roster);
      return [h('div', { class: 'directory-layout' }, organizationTree(ctx, data, values),
        h('div', { class: 'directory-detail' },
          h('section', { class: 'panel directory-summary' }, icon('people'), h('div', {},
            h('h3', { text: selected?.districtName || selectedRegion?.name || '전체 구성원' }),
            h('p', { class: 'muted', text: selected ? `${selected.regionName} / ${selected.districtName}`
              : `${data.regions.length}개 지역 · ${data.districts.length}개 구역` }))),
          memberPanel))];
    },
  });
}

function codes(ctx) {
  const endpoint = '/api/programs/codes/data/items';
  return mountData(ctx, {
    clientKeys: ['q', 'group'],
    fields: (data, values) => [
      field('코드 그룹', select([['', '전체 그룹'], ...data.groups.map((row) => [row.code, row.name])], values.group, { name: 'group' })),
      keyword(values.q, '코드, 코드명'),
    ],
    render(data, values, context, refresh) {
      const groupNames = new Map(data.groups.map(({ code, name }) => [code, name]));
      const items = data.items.filter((row) => (!values.group || row.groupCode === values.group)
        && anyText({ ...row, groupName: groupNames.get(row.groupCode) }, values.q, ['name', 'code', 'groupCode', 'groupName']));
      const groups = h('nav', { class: 'panel directory-tree', 'aria-label': '코드 그룹' },
        h('h3', { text: '코드 그룹' }),
        directoryChoice(ctx, 'group', '', !values.group, 'grid', '전체 그룹'),
        data.groups.map((row) => directoryChoice(ctx, 'group', row.code, values.group === row.code, 'file',
          row.name, `${row.code} · ${active(row) ? '사용' : '미사용'}`)));
      const open = (row) => {
        const editing = Boolean(row);
        const group = input('groupCode', row?.groupCode || values.group, { required: true, maxlength: 60, readonly: editing });
        const code = input('code', row?.code, { required: true, maxlength: 60, readonly: editing });
        const name = input('name', row?.name, { required: true, maxlength: 100 });
        const order = input('sortOrder', row?.sortOrder ?? 0, { required: true, type: 'number', min: 0, step: 1 });
        editor(context, editing ? '공통코드 수정' : '공통코드 추가', [
          field('그룹 코드', group), field('코드', code), field('코드명', name), field('표시 순서', order),
        ], values => {
          const body = { ...values, sortOrder: Number(values.sortOrder), version: row?.version };
          return editing ? context.api.put(`${endpoint}/${encodeURIComponent(row.groupCode)}/${encodeURIComponent(row.code)}`, body)
            : context.api.post(endpoint, body);
        }, refresh);
      };
      const canWrite = context.permissions?.write;
      const remove = row => editor(context, '공통코드 삭제', [h('p', {
        text: `${row.groupCode} / ${row.code} · ${row.name} 코드를 삭제하시겠습니까? 업무 자료에서 사용 중인 코드는 삭제할 수 없습니다.`,
      })], () => context.api.del(`${endpoint}/${encodeURIComponent(row.groupCode)}/${encodeURIComponent(row.code)}?version=${encodeURIComponent(row.version)}`),
      refresh, { submitText:'삭제', busyText:'삭제 중…', successText:'삭제되었습니다.' });
      const details = section(`${groupNames.get(values.group) || '공통코드'} (${items.length}건)`, [
          column('groupCode', '그룹', (row) => groupNames.get(row.groupCode) || row.groupCode),
          column('code', '코드'), column('name', '코드명'), column('sortOrder', '표시 순서'),
          ...(canWrite ? [column('actions', '관리', row => h('div', { class:'actions' },
            action('수정', () => open(row), 'small'), action('삭제', () => remove(row), 'small danger')))] : []),
        ], items);
      details.classList.add('panel', 'directory-detail');
      if (canWrite) details.firstElementChild.after(h('div', { class: 'actions' },
        action('공통코드 추가', () => open(), 'primary')));
      return [h('div', { class: 'directory-layout' }, groups, details)];
    },
  });
}

export async function mount(ctx) {
  if (ctx.programId === 'organization') return organization(ctx);
  if (ctx.programId === 'codes') return codes(ctx);
  if (ctx.programId === 'settings') return (await import('./settings.js')).mount(ctx);
}
