import { badge, field, h, select, table } from '../js/ui.js';
import { action, anyText, column, districtKey, districtSelect, editor, editorActions, input, mountData, saveRow, section } from './business-ui.js';
import { mobileRecordList } from './mobile-record-list.js';
import { icon } from '../js/icons.js';

const active = (row) => row.useInd === 'Y' || row.active === true;
const useName = (row) => badge(active(row) ? '사용' : '미사용', active(row) ? 'ok' : '');
const keyword = (value, placeholder) => field('검색', input('q', value, { type: 'search', placeholder }));
const membersFormat = new Intl.NumberFormat('ko-KR');
const codeMap = (data, group) => new Map((data.memberCodes || []).filter((row) => row.groupCode === group)
  .map((row) => [row.code, row.name]));

function directoryChoice(ctx, fieldName, value, selected, glyph, label, detail) {
  const button = h('button', { type: 'button', class: 'directory-choice', 'aria-pressed': String(selected) },
    icon(glyph), h('span', {}, h('strong', { text: label }), detail ? h('small', { text: detail }) : null));
  button.addEventListener('click', () => {
    const control = ctx.container.querySelector('.business-filters form')?.elements.namedItem(fieldName);
    if (!control || control.disabled) return;
    control.value = value;
    control.focus({ preventScroll: true });
    control.form.requestSubmit();
  });
  return button;
}

function organizationTree(ctx, data, values) {
  const selected = districtKey(values);
  const tree = h('nav', { class: 'directory-tree panel', 'aria-label': '조직 구조' },
    h('h3', { text: '조직 구조' }),
    directoryChoice(ctx, 'scope', '', !selected, 'grid', '전체 조직'));
  for (const region of data.regions) {
    const districts = data.districts.filter((row) => row.regionCode === region.regionCode);
    tree.append(h('details', { open: true },
      h('summary', {}, icon('chevron'), h('span', {}, h('strong', { text: region.name }),
        h('small', { text: `${region.regionCode} · ${region.active ? '사용' : '미사용'} · ${districts.length}개 구역` }))),
      h('div', { class: 'directory-branches' }, districts.map((row) =>
        directoryChoice(ctx, 'scope', districtKey(row), selected === districtKey(row), 'flow',
          row.districtName, `${row.districtCode} · ${active(row) ? '사용' : '미사용'}`)))));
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
  return mountData(ctx, {
    xlsx: 'organization.xlsx', exportHost: ctx.pageActions,
    fields: (data, values) => [
      field('구역', districtSelect(data.districts, 'scope', districtKey(values))),
      keyword(values.q, '이름, 구역, 반'),
      field('사용 여부', select([['', '전체'], ['Y', '사용'], ['N', '미사용']], values.use, { name: 'use' })),
    ],
    render(data, values, context, refresh) {
      const canWrite = context.permissions?.write;
      const classes = codeMap(data, 'PS02');
      const titles = codeMap(data, 'PS01');
      const occupations = codeMap(data, 'PS03');
      const open = (row = {}) => {
        const textField = (label, name, maxlength = 60, required = false) =>
          field(label, input(name, row[name], { maxlength, required }));
        editor(context, row.id ? '구성원 편집' : '구성원 등록', [
          textField('이름', 'name', 60, true), textField('관리 코드', 'code', 80),
          field('구역', districtSelect(data.districts, 'scope', districtKey(row.id ? row : values), '미소속')),
          codeField('className', '반', classes, row.className),
          codeField('title', '직책', titles, row.title),
          codeField('job', '직업구분', occupations, row.job),
          row.id ? field('사용 여부', select([['Y', '사용'], ['N', '미사용']], row.useInd || 'Y', { name: 'useInd' })) : null,
        ], (body) => saveRow(context, endpoint, row, body), refresh);
      };
      const members = data.members;
      const activeCount = members.filter(active).length;
      const roster = mobileRecordList(table([
        column('name', '이름'),
        column('districtName', '소속', (row) => [row.regionName, row.districtName].filter(Boolean).join(' / ') || '미소속'),
        column('className', '반', (row) => classes.get(row.className) || row.className),
        column('title', '직책', (row) => titles.get(row.title) || row.title),
        column('job', '직업구분', (row) => occupations.get(row.job) || row.job),
        column('useInd', '사용 여부', useName),
        ...(canWrite ? [column('actions', '관리', (row) => active(row)
          ? editorActions(context, endpoint, row, open, refresh, '사용 해제')
          : action('편집', () => open(row), 'small'))] : []),
      ], members, '조건에 맞는 구성원이 없습니다.'), 0);
      const selected = data.districts.find((row) => districtKey(row) === districtKey(values));
      const register = canWrite ? action('구성원 등록', () => open(), 'primary') : null;
      register?.prepend(icon('plus'));
      const memberPanel = h('section', { class: 'panel organization-roster' },
          h('header', { class: 'organization-roster-head' },
            h('div', {}, h('h3', { text: '구성원 명부' }),
              h('p', { class: 'muted', text: `조회 ${membersFormat.format(members.length)}명 · 사용 ${membersFormat.format(activeCount)}명 · 미사용 ${membersFormat.format(members.length - activeCount)}명` })),
            register), roster);
      return [h('div', { class: 'directory-layout' }, organizationTree(ctx, data, values),
        h('div', { class: 'directory-detail' },
          h('section', { class: 'panel directory-summary' }, icon('people'), h('div', {},
            h('h3', { text: selected?.districtName || '전체 구성원' }),
            h('p', { class: 'muted', text: selected ? `${selected.regionName} / ${selected.districtName}`
              : `${data.regions.length}개 지역 · ${data.districts.length}개 구역` }))),
          memberPanel))];
    },
  });
}

function codes(ctx) {
  return mountData(ctx, {
    clientKeys: ['q', 'group'],
    fields: (data, values) => [
      field('코드 그룹', select([['', '전체 그룹'], ...data.groups.map((row) => [row.code, row.name])], values.group, { name: 'group' })),
      keyword(values.q, '코드, 코드명'),
    ],
    render(data, values) {
      const groupNames = new Map(data.groups.map(({ code, name }) => [code, name]));
      const items = data.items.filter((row) => (!values.group || row.groupCode === values.group)
        && anyText({ ...row, groupName: groupNames.get(row.groupCode) }, values.q, ['name', 'code', 'groupCode', 'groupName']));
      const groups = h('nav', { class: 'panel directory-tree', 'aria-label': '코드 그룹' },
        h('h3', { text: '코드 그룹' }),
        directoryChoice(ctx, 'group', '', !values.group, 'grid', '전체 그룹'),
        data.groups.map((row) => directoryChoice(ctx, 'group', row.code, values.group === row.code, 'file',
          row.name, `${row.code} · ${active(row) ? '사용' : '미사용'}`)));
      const details = section(`${groupNames.get(values.group) || '공통코드'} (${items.length}건)`, [
          column('groupCode', '그룹', (row) => groupNames.get(row.groupCode) || row.groupCode),
          column('code', '코드'), column('name', '코드명'), column('sortOrder', '표시 순서'),
        ], items);
      details.classList.add('panel', 'directory-detail');
      return [h('div', { class: 'directory-layout' }, groups, details)];
    },
  });
}

export async function mount(ctx) {
  if (ctx.programId === 'organization') return organization(ctx);
  if (ctx.programId === 'codes') return codes(ctx);
  if (ctx.programId === 'settings') return (await import('./settings.js')).mount(ctx);
}
