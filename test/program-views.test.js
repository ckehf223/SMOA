import test from 'node:test';
import assert from 'node:assert/strict';
import { withProgramViews } from '../frontend/assets/js/program-views.js';
import { menuTree } from '../frontend/assets/js/menu-layout.js';
import { createViewStateStore } from '../frontend/assets/js/view-state.js';

const sheet = { programId: 'callingSheet', name: '콜링시트', group: '콜링', page: '/pages/callingSheet.html',
  module: 'callingSheet', actions: ['read', 'write', 'export'], sortOrder: 115 };
const permission = { access: true, read: true, write: false, export: false };
const readScope = { type: 'ORG', districts: [{ regionCode: 'R1', districtCode: 'D1' }] };
const writeScope = { type: 'ORG', districts: [] };
const fixture = () => ({ accountId: 'one', menus: [{ programId: 'callingManage', group: '콜링', sortOrder: 100 },
  { ...sheet }, { programId: 'callingStats', group: '콜링', sortOrder: 120 }],
permissions: { callingSheet: { ...permission } }, actionScopes: { callingSheet: { read: readScope, write: writeScope } },
dataScope: { type: 'ALL', districts: [] } });

test('서버가 콜링시트 메뉴를 허용한 경우에만 노션 보기를 바로 뒤에 배치한다', () => {
  const me = fixture(), result = withProgramViews(me);
  assert.deepEqual(result.menus.map(item => item.programId), ['callingManage', 'callingSheet', 'callingSheetNotion', 'callingStats']);
  const alias = result.menus[2];
  assert.equal(alias.name, '콜링시트(노션)');
  assert.equal(alias.module, 'callingSheetNotion');
  assert.equal(alias.sourceProgramId, 'callingSheet');
  for (const key of ['page', 'group', 'actions', 'sortOrder']) assert.deepEqual(alias[key], me.menus[1][key]);
  assert.deepEqual(menuTree(result.menus)[0].children.map(item => item.programId), result.menus.map(item => item.programId));
});

test('원본 메뉴가 없으면 권한 맵에 ID가 있어도 노션 보기를 만들지 않는다', () => {
  const me = fixture();
  me.menus = me.menus.filter(item => item.programId !== 'callingSheet');
  const result = withProgramViews(me);
  assert.ok(!result.menus.some(item => item.programId === 'callingSheetNotion'));
  assert.equal(result.permissions.callingSheetNotion, undefined);
  assert.equal(result.actionScopes.callingSheetNotion, undefined);
});

test('조회·편집·내보내기 권한과 동작별 구역 범위를 원본과 동일하게 전달한다', () => {
  const me = fixture(), result = withProgramViews(me);
  assert.deepEqual(result.permissions.callingSheetNotion, permission);
  assert.deepEqual(result.actionScopes.callingSheetNotion, { read: readScope, write: writeScope });
  assert.notDeepEqual(result.actionScopes.callingSheetNotion.read, result.dataScope);
  assert.equal(result.permissions.callingSheetNotion.write, false);
  assert.equal(result.permissions.callingSheetNotion.export, false);
});

test('서버 응답을 수정하지 않고 반복 적용과 메뉴 갱신에서도 별칭이 중복되지 않는다', () => {
  const me = fixture(), before = structuredClone(me);
  Object.freeze(me.menus); Object.freeze(me.permissions); Object.freeze(me.actionScopes); Object.freeze(me);
  const first = withProgramViews(me), second = withProgramViews(first);
  assert.deepEqual(me, before);
  assert.deepEqual(second, first);
  assert.equal(second.menus.filter(item => item.programId === 'callingSheetNotion').length, 1);
  first.permissions.callingSheetNotion.write = true;
  assert.equal(me.permissions.callingSheet.write, false);
});

test('콜링시트 권한이 회수되면 이전 보기와 파생 권한도 함께 사라진다', () => {
  const previous = withProgramViews(fixture());
  previous.menus = previous.menus.filter(item => item.programId !== 'callingSheet');
  delete previous.permissions.callingSheet;
  delete previous.actionScopes.callingSheet;
  const result = withProgramViews(previous);
  assert.ok(!result.menus.some(item => item.programId === 'callingSheetNotion'));
  assert.equal(result.permissions.callingSheetNotion, undefined);
  assert.equal(result.actionScopes.callingSheetNotion, undefined);
});

test('같은 자료를 쓰는 두 화면도 조회 상태는 각 메뉴 ID로 나누어 보존한다', () => {
  const values = new Map();
  const store = createViewStateStore('one', { getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) });
  store.scope('callingSheet').set('sheet-query', { foundFrom: '2026-12-15' });
  store.scope('callingSheetNotion').set('sheet-query', { foundFrom: '' });
  assert.deepEqual(store.scope('callingSheet').get('sheet-query'), { foundFrom: '2026-12-15' });
  assert.deepEqual(store.scope('callingSheetNotion').get('sheet-query'), { foundFrom: '' });
});
