import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewStateStore } from '../frontend/assets/js/view-state.js';
import { createWorkspaceTabs } from '../frontend/assets/js/workspace-tabs.js';
import { programSession } from '../frontend/assets/js/program-session.js';

const menus = ['dashboard','callingSheet','callingSheetNotion','callingAssign'].map(programId => ({programId}));
function setup() {
  const items = new Map();
  const storage = { getItem:key=>items.get(key), setItem:(key,value)=>items.set(key,value), removeItem:key=>items.delete(key) };
  return (account = 'one') => {
    const store = createViewStateStore(account, storage);
    const tabs = createWorkspaceTabs(store, menus);
    return { store, tabs };
  };
}

test('같은 메뉴에 탭 하나, 다른 메뉴와 계정에는 독립적인 조건과 위치', () => {
  const enter = setup();
  const { store, tabs } = enter();
  for (const [i, {programId}] of menus.entries()) {
    const key = tabs.open(programId);
    assert.equal(tabs.open(programId), key);
    const view = store.scope(programId);
    view.set('workspace.page', i + 1);
    view.set('workspace.position', {top:i * 100});
    view.dispose();
  }
  assert.equal(tabs.open('missing'), undefined);
  assert.deepEqual(tabs.ids(), menus.map(m => m.programId));
  assert.deepEqual(enter('other').tabs.ids(), []);
  const resumed = enter();
  assert.deepEqual(resumed.tabs.ids(), tabs.ids());
  assert.equal(resumed.store.scope('callingAssign').page(), 4);
  assert.equal(resumed.store.scope('callingSheetNotion').get('workspace.position').top, 200);
});

test('개별 닫기는 해당 화면만 폐기하고 이전 비동기 쓰기와 예전 방문 기록을 무효화한다', () => {
  const { store, tabs } = setup()();
  tabs.open('dashboard');
  const key = tabs.open('callingSheet');
  tabs.open('callingAssign');
  const old = store.scope('callingSheet'), live = store.scope('callingAssign');
  old.set('workspace.page', 3);
  assert.equal(tabs.close('callingSheet'), 'dashboard');
  old.set('workspace.page', 4);
  live.set('workspace.page', 2);
  assert.equal(store.scope('callingSheet').page(), 1);
  assert.equal(store.scope('callingAssign').page(), 2);
  assert.notEqual(key, tabs.open('callingSheet'));
  assert.equal(tabs.close('dashboard'), 'callingAssign');
});

test('권한이 사라진 화면 제거, 전체 닫기 후에는 지연된 입력도 복원하지 않는다', () => {
  const enter = setup();
  const { store,tabs } = enter();
  tabs.open('callingSheet'); tabs.open('callingAssign');
  const sheet = store.scope('callingSheet'), assign = store.scope('callingAssign');
  sheet.set('filters', {q:'test'});
  tabs.restrict([menus[3]]);
  assert.deepEqual(tabs.ids(), ['callingAssign']);
  assert.equal(tabs.open('callingSheet'), undefined);
  sheet.set('filters',{q:'late'});
  assert.equal(store.scope('callingSheet').get('filters'), undefined);
  assign.set('workspace.page', 5);
  tabs.clear();
  assign.set('workspace.page', 6);
  assert.deepEqual(enter().tabs.ids(), []);
  assert.equal(enter().store.scope('callingAssign').page(), 1);
});

test('이탈한 화면은 늦은 응답을 사용하거나 다시 조회·저장·다운로드할 수 없다', async () => {
  const requests = [], pending = Promise.withResolvers(), controller = new AbortController();
  const old = programSession({get:(url, options) => {
    requests.push(options.signal);
    return pending.promise;
  }}, controller.signal);
  const response = old.api.get('/old',{signal:new AbortController().signal});
  controller.abort();
  pending.resolve('late');
  await assert.rejects(response, { name:'AbortError' });
  for (const method of ['get','post','put','del','patch','files','download']) {
    await assert.rejects(old.api[method]('/stale'), {name:'AbortError'});
  }
  assert.equal(requests.length, 1);
  assert.equal(requests[0].aborted, true);
});

test('분리한 탭은 저장·다운로드·조회·조건 변경을 막고 복귀 전 요청도 무효화한다', async () => {
  const {store} = setup()();
  const view = store.scope('callingAssign');
  view.set('workspace.page',3);
  const pending = Promise.withResolvers(), sent = [], controller = new AbortController();
  const session = programSession({
    get: key => { sent.push(key); return key === 'before' ? pending.promise : key; },
    put: key => sent.push(key), download: key => sent.push(key),
  },controller.signal);
  const old = session.api.get('before');
  view.suspend();
  session.suspend();
  view.set('workspace.page',1);
  for (const op of ['get','put','download']) await assert.rejects(session.api[op]('hidden'),{name:'AbortError'});
  session.resume();
  view.resume();
  pending.resolve('late');
  await assert.rejects(old,{name:'AbortError'});
  assert.equal(view.page(),3);
  assert.equal(await session.api.get('now'),'now');
  assert.deepEqual(sent,['before','now']);
  controller.abort();
  assert.throws(()=>session.resume(),{name:'AbortError'});
});

test('동시에 진행 중인 저장은 각각 한 번만 호출하고 모두 끝난 후에만 이동할 수 있다', async () => {
  const calls = [], a = Promise.withResolvers(), b = Promise.withResolvers();
  const current = programSession({ put: key => {
    calls.push(key);
    return key === 'a' ? a.promise : b.promise;
  } }, new AbortController().signal);
  const first = current.api.put('a'), second = current.api.put('b');
  assert.equal(current.saving, true);
  a.resolve(true); await first;
  assert.equal(current.saving, true);
  b.reject(new Error('failed'));
  await assert.rejects(second, /failed/);
  assert.equal(current.saving, false);
  assert.deepEqual(calls, ['a','b']);
});
