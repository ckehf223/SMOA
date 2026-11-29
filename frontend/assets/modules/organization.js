import { badge, field, h, select, table } from '../js/ui.js';
import { action, anyText, column, districtKey, districtSelect, editor, editorActions, input, mountData, saveRow, section } from './business-ui.js';
import { mobileRecordList } from './mobile-record-list.js';

const active = (row) => row.useInd === 'Y' || row.active === true;
const useName = (row) => badge(active(row) ? '사용' : '미사용', active(row) ? 'ok' : '');
const keyword = (value, placeholder) => field('검색', input('q', value, { type: 'search', placeholder }));
const membersFormat = new Intl.NumberFormat('ko-KR');
const codeMap = (data, group) => new Map((data.memberCodes || []).filter((row) => row.groupCode === group)
  .map((row) => [row.code, row.name]));

function codeField(name, label, options, value = '') {
  if (!options.size) return field(label, input(name, value, { maxlength: 60 }));
  const choices = [['', '미지정'], ...options];
  if (value && !options.has(value)) choices.push([value, value + ' (기존 값)']);
  return field(label, select(choices, value, { name }));
}

function organization(ctx) {
  const endpoint = '/api/programs/organization/data/members';
  return mountData(ctx, {
    xlsx: 'organization.xlsx',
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
      return [
        h('section', { class: 'organization-roster' },
          h('header', { class: 'organization-roster-head' },
            h('div', {}, h('h3', { text: '구성원 명부' }),
              h('p', { class: 'muted', text: `조회 ${membersFormat.format(members.length)}명 · 사용 ${membersFormat.format(activeCount)}명 · 미사용 ${membersFormat.format(members.length - activeCount)}명` })),
            canWrite ? action('구성원 등록', () => open(), 'primary') : null),
          roster),
        h('div', { class: 'grid2' },
          section('지역', [column('regionCode', '지역 코드'), column('name', '지역명'), column('active', '사용 여부', useName)], data.regions),
          section('구역', [column('districtCode', '구역 코드'), column('regionName', '지역'), column('districtName', '구역명'),
            column('active', '사용 여부', useName)], data.districts)),
      ];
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
      return [
        section(`공통코드 (${items.length}건)`, [
          column('groupCode', '그룹', (row) => groupNames.get(row.groupCode) || row.groupCode),
          column('code', '코드'), column('name', '코드명'), column('sortOrder', '표시 순서'),
        ], items),
        section('코드 그룹', [column('code', '그룹 코드'), column('name', '그룹명'), column('useInd', '사용 여부', useName)], data.groups),
      ];
    },
  });
}

export async function mount(ctx) {
  if (ctx.programId === 'organization') return organization(ctx);
  if (ctx.programId === 'codes') return codes(ctx);
  if (ctx.programId === 'settings') return (await import('./settings.js')).mount(ctx);
}
