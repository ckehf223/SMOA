import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewStateStore } from '../frontend/assets/js/view-state.js';

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key), values };
}
class Control extends EventTarget {
  constructor(value = '', type = 'text', tagName = 'INPUT') { super(); this.tagName = tagName; this.type = type; this.value = value; this.checked = false; }
  change(value) { if (typeof value === 'boolean') this.checked = value; else this.value = value; this.dispatchEvent(new Event('change')); }
}
const select = (values, value = values[0]) => Object.assign(new Control(value, 'select-one', 'SELECT'), { options: values.map(value => ({ value, disabled: false })) });

test('메뉴·하위 화면별 기간과 검색 조건을 각각 저장하고 새 세션 렌더에서 복원한다', () => {
  const saved = storage(), store = createViewStateStore('user-a', saved);
  const a = store.scope('memberData'), from = new Control('2026-12-01', 'date'), unknown = new Control('', 'checkbox');
  a.bind('summary', { from, unknown }); from.change('2026-11-01'); unknown.change(true);
  a.set('activeTab', 'findings'); a.set('findings', { from: '2026-10-01' }); a.dispose();
  const b = store.scope('classData'), second = new Control('2026-12-01', 'date'); b.bind('summary', { from: second }); second.change('2026-12-05'); b.dispose();
  const again = createViewStateStore('user-a', saved).scope('memberData'), restored = new Control('', 'date'), checked = new Control('', 'checkbox');
  again.bind('summary', { from: restored, unknown: checked });
  assert.equal(restored.value, '2026-11-01'); assert.equal(checked.checked, true);
  assert.equal(again.get('activeTab'), 'findings'); assert.equal(again.get('findings').from, '2026-10-01');
  assert.equal(store.scope('classData').get('summary').from, '2026-12-05');
});

test('같은 브라우저에서도 계정별 검색 조건을 섞지 않는다', () => {
  const saved = storage(); createViewStateStore('one', saved).scope('people').set('filters', { q: '가상 조건' });
  assert.equal(createViewStateStore('two', saved).scope('people').get('filters'), undefined);
});

test('메뉴 이탈 시 이벤트 없는 기간 단축버튼 변경도 저장하고 늦은 이전 화면 저장을 차단한다', () => {
  const store = createViewStateStore('one', storage()), view = store.scope('calling'), from = new Control('', 'date');
  view.bind('list', { from }); from.value = '2026-12-05'; view.dispose();
  from.change('2020-01-01'); view.set('list', { from: '2020-01-01' });
  assert.equal(store.scope('calling').get('list').from, '2026-12-05');
});

test('명시적인 이동 조건은 저장된 과거 조건보다 우선하고 이후 변경은 기억한다', () => {
  const store = createViewStateStore('one', storage()); store.scope('memberData').set('summary', { from: 'old', district: 'old' });
  const linked = store.scope('memberData', { restore: false }), from = new Control('linked'); linked.bind('summary', { from });
  assert.equal(from.value, 'linked'); assert.equal(linked.get('activeTab', 'summary'), 'summary');
  from.change('changed'); assert.equal(linked.get('summary').from, 'changed'); linked.dispose();
  assert.equal(store.scope('memberData').get('summary').from, 'changed');
});

test('권한·선택 목록에서 사라진 구역은 복원하지 않는다', () => {
  const store = createViewStateStore('one', storage()), view = store.scope('people');
  view.set('filters', { district: 'removed', q: '조건' });
  const district = select(['', 'allowed']), q = new Control(''); view.bind('filters', { district, q });
  assert.equal(district.value, ''); assert.equal(q.value, '조건'); view.dispose();
  assert.equal(store.scope('people').get('filters').district, '');
});

test('종속 선택 목록이 채워진 뒤 저장된 값을 재적용할 수 있다', () => {
  const view = createViewStateStore('one', storage()).scope('memberData'); view.set('filters', { member: '88' });
  const member = select(['']), binding = view.bind('filters', { member }); assert.equal(member.value, '');
  member.options.push({ value: '88', disabled: false }); binding.restore(); assert.equal(member.value, '88');
});

test('같은 하위 화면을 다시 만들 때 이전 바인딩을 교체하고 최근 값만 유지한다', () => {
  const store = createViewStateStore('one', storage()), view = store.scope('regionData'), old = new Control('');
  const previous = view.bind('summary', { q: old }); old.value = '마지막 조건';
  const current = new Control(''); view.bind('summary', { q: current }); assert.equal(current.value, '마지막 조건');
  current.change('새 조건'); old.change('지연된 예전 조건'); previous.capture(); view.dispose();
  assert.equal(store.scope('regionData').get('summary').q, '새 조건');
});

test('초기화한 기본값은 메뉴를 다녀와도 유지한다', () => {
  const store = createViewStateStore('one', storage()), view = store.scope('calling'), from = new Control('default');
  view.bind('list', { from }); from.change('custom'); from.value = 'default'; view.dispose();
  const again = new Control(''); store.scope('calling').bind('list', { from: again }); assert.equal(again.value, 'default');
});

test('업로드·비밀번호·hidden 입력은 등록돼도 저장하지 않는다', () => {
  const saved = storage(), view = createViewStateStore('one', saved).scope('records');
  view.bind('search', { q: new Control('검색'), password: new Control('secret', 'password'), file: new Control('private.xlsx', 'file'), hidden: new Control('private', 'hidden') });
  view.capture(); assert.deepEqual(view.get('search'), { q: '검색' });
  assert.ok(![...saved.values.values()].join('').includes('secret'));
});

test('로그아웃 정리는 활성 바인딩과 저장 내용을 제거하고 지연 쓰기로 되살리지 않는다', () => {
  const saved = storage(), store = createViewStateStore('one', saved), view = store.scope('people'), q = new Control('');
  view.bind('list', { q }); q.change('조건'); store.clear(); q.change('늦은 조건'); view.set('list', { q: '늦은 조건' });
  assert.equal(saved.values.size, 0); assert.equal(createViewStateStore('one', saved).scope('people').get('list'), undefined);
});

test('저장소가 차단되거나 손상돼도 현재 앱의 화면 이동은 동작한다', () => {
  for (const broken of [{ getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } }, { getItem() { return 'broken'; } }]) {
    const store = createViewStateStore('one', broken); store.scope('people').set('list', { q: '조건' });
    assert.equal(store.scope('people').get('list').q, '조건'); store.clear();
  }
});
