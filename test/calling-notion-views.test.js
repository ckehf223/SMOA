import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateRowMenuLayout, appendManagementColumn, createNotionState, moveManagementLast, notionColumnsFor, notionViews, notionColor, withSheetManagement } from '../frontend/assets/modules/calling-notion-views.js';
import { createColumnFilters } from '../frontend/assets/modules/calling-sheet-filters.js';

const districts = Array.from({ length: 10 }, (_, i) => ['R1\u001fD' + (i + 1), (i + 1) + '구역']);
const views = notionViews(districts);
test('콜링시트 행 메뉴는 PC와 휴대폰 표 맨 앞에 표시하며 저장한 속성 순서를 유지한다', () => {
  const original = [{key:'callStatus'}, {key:'foundDate'}, {key:'targetName'}];
  const action = {key:'rowMenu'};
  const custom = {columnLayout:original.map(column => column.key)};
  assert.deepEqual(withSheetManagement({}, original, [action], true), [action,original[2],original[0],original[1]]);
  assert.deepEqual(withSheetManagement({}, original, [action], false), [action,...original]);
  assert.deepEqual(withSheetManagement(custom, original, [action], true), [action,...original]);
  assert.deepEqual(withSheetManagement({}, original, [], true), original);
  assert.deepEqual(original.map(column => column.key), custom.columnLayout);
});
test('배분 표에 관리 열을 추가할 때 선택 칸과 이미 옮긴 열의 너비와 순서를 보존한다', () => {
  const saved = {order:[0,1,3,2],widths:{0:60,3:140},adjustments:{1:18}};
  assert.deepEqual(appendManagementColumn(saved,4), {...saved,order:[0,1,3,2,4]});
  assert.deepEqual(saved.order,[0,1,3,2]);
  assert.equal(appendManagementColumn(saved,3),null);
  assert.equal(appendManagementColumn({order:[0,1,1]},3),null);
  assert.equal(appendManagementColumn(null,3),null);
});
test('관리 열을 마지막으로 옮겨도 기존 표의 속성별 너비와 순서를 보존한다', () => {
  const saved = {order:[0,1,2,3,5,4,6],widths:{0:76,2:98,6:250},adjustments:{1:-15,5:47}};
  assert.deepEqual(moveManagementLast(saved,7), {
    order:[0,1,2,4,3,5,6],widths:{6:76,1:98,5:250},adjustments:{0:-15,4:47}
  });
  assert.equal(moveManagementLast(saved,6),null);
  assert.equal(moveManagementLast(null,7),null);
  assert.equal(moveManagementLast({order:[0,1,1]},3),null);
});
test('기존 관리 열의 너비를 버리고 각 속성과 배분 선택 칸의 순서와 너비를 유지한다',()=>{
  assert.deepEqual(migrateRowMenuLayout({order:[0,2,1,3],widths:{0:49,1:150,3:76},adjustments:{2:12}},4),
    {order:[0,1,3,2],widths:{1:49,2:150},adjustments:{3:12}});
  assert.equal(migrateRowMenuLayout({order:[1,1]},2),null);
  assert.equal(migrateRowMenuLayout(null,2),null);
});
const find = label => views.find(view => view.label === label);
function matches(label, row) {
  return Object.entries(find(label).columns).every(([key, rule]) =>
    rule.values.includes(row[key] || '') !== rule.exclude);
}

test('노션 21개 보기 순서와 조회 권한에 따른 구역·재콜링 탭', () => {
  assert.deepEqual(views.map(view => view.label), [
    '콜링시트', '신규건', ...districts.map(([, label]) => label),
    '1차콜링', '2차콜링', '3차콜링', '4차콜링', '미지정건', '만픽건',
    '2구역 재콜링세팅', '9구역 재콜링세팅', '10구역 재콜링세팅',
  ]);
  const scoped = notionViews([districts[1]]);
  assert.deepEqual(scoped.filter(view => view.label.includes('구역')).map(view => view.label), ['2구역', '2구역 재콜링세팅']);
  assert.equal(scoped.find(view => view.label === '3차콜링').columns.district, undefined);
  assert.equal(matches('1구역', {district: districts[9][0]}), false);
  assert.equal(matches('1구역', {district: districts[0][0]}), true);
});

test('신규건은 0차 결과 공란, 미지정건은 구역 미지정, 만픽건은 결과명 기준', () => {
  assert.ok(matches('신규건', {callStatus: 'NEW'}));
  assert.ok(!matches('신규건', {callStatus: 'NEW', callResult: '비합'}));
  assert.ok(!matches('신규건', {callStatus: '1차'}));
  assert.ok(!matches('미지정건', {assignedUserName: '가상 담당자'}));
  assert.deepEqual(find('미지정건').columns.district, {values:[],exclude:false});
  const named = notionViews([['R1\u001fD0','구역 미지정']]).find(view => view.key==='unassigned');
  assert.deepEqual(named.columns.district, {values:['R1\u001fD0'],exclude:false});
  assert.ok(!matches('미지정건', {district: districts[4][0]}));
  assert.ok(matches('만픽건', {callResult: '만남픽스'}));
  assert.ok(matches('만픽건', {callResult: '만픽'}));
  assert.ok(!matches('만픽건', {callResult: '부재', manpikConfirmedAt: '2026-12-12'}));
});

test('1~4차 상태와 이전 차수 담당, 4구역 예외, 결과 포함 및 제외', () => {
  const previous = {'round-1': '가상1', 'round-2': '가상2'};
  for (const n of [1, 2, 3]) {
    const row = {callStatus: n + '차', ...previous};
    assert.ok(matches(n + '차콜링', row));
    for (const callResult of ['차단', '비합', '거절', '다른 번호']) {
      assert.ok(!matches(n + '차콜링', {...row, callResult}));
    }
  }
  assert.ok(!matches('2차콜링', {callStatus: '2차'}));
  assert.ok(!matches('3차콜링', {callStatus: '3차', 'round-1': '가상1'}));
  assert.ok(!matches('3차콜링', {callStatus: '3차', ...previous, district: districts[3][0]}));
  assert.ok(matches('4차콜링', {callStatus: '4차', callResult: '문자티엠'}));
  for (const callResult of ['차단','거절','비합','만남픽스','']) {
    assert.ok(matches('4차콜링', {callStatus: '4차', callResult}));
  }
  assert.ok(!matches('4차콜링', {callStatus:'5차',callResult:'거절'}));
});

test('재콜링세팅의 구역별 상태와 제외 결과', () => {
  const second = {district: districts[1][0], callStatus:'4차', callResult:'부재'};
  assert.ok(matches('2구역 재콜링세팅', second));
  assert.ok(!matches('2구역 재콜링세팅', {...second, 'round-5':'가상5'}));
  assert.ok(!matches('2구역 재콜링세팅', {...second, callResult:'다음주 재콜링'}));
  assert.ok(matches('9구역 재콜링세팅', {...second, district:districts[8][0], callResult:'다음주 재콜링'}));
  assert.ok(!matches('10구역 재콜링세팅', {...second, district:districts[9][0]}));
  assert.ok(matches('10구역 재콜링세팅', {...second, district:districts[9][0], callStatus:'5차'}));
  assert.ok(!matches('10구역 재콜링세팅', {...second, district:districts[9][0], callStatus:'5차', callResult:'수능'}));
});

test('보기마다 열 순서·너비·공개 속성 분리, 원본 색상', () => {
  const columns = ['callStatus', 'foundDate', 'callResult', 'targetName', 'introducerName', 'phone', 'district',
    'sexCode', 'ageText', 'residence', 'preferredPlace', 'notes', 'consultTopic', 'manpikConfirmedAt',
    'manpikInfo', 'round-1', 'round-2', 'round-3', 'round-4', 'round-5', 'assignedUserName'].map(key => ({key}));
  const list = label => notionColumnsFor(find(label), columns);
  assert.equal(list('콜링시트').length, 20);
  assert.equal(list('콜링시트')[4].key, 'phone');
  assert.deepEqual(list('신규건').map(c=>c.key), [
    'callStatus','foundDate','callResult','introducerName','targetName','phone','ageText','district','sexCode',
    'residence','preferredPlace','notes','manpikConfirmedAt','manpikInfo','round-1','round-2','round-3',
  ]);
  assert.deepEqual(list('4차콜링').map(c=>c.key), [
    'callStatus','foundDate','callResult','introducerName','targetName','phone','ageText','sexCode','residence',
    'preferredPlace','notes','manpikConfirmedAt','manpikInfo','round-1','round-2','round-3','round-4',
  ]);
  for(const view of views)assert.ok(!notionColumnsFor(view,columns).some(c=>c.key==='assignedUserName'));
  assert.equal(list('2구역 재콜링세팅')[4].key, 'introducerName');
  assert.equal(list('2차콜링').find(column => column.key === 'notes').pixels, 800);
  assert.equal(list('만픽건').length, 13);
  assert.ok(!columns.some(column => column.pixels));
  assert.equal(notionColor('차단'), 'red');
  assert.equal(notionColor('재콜링 요청'), 'green');
});

test('보기 전환·재진입 시 검색과 정렬, 열 필터 변경·해제·기본값 복원은 해당 탭에만 적용', () => {
  const controls = { q: { value: '' }, sort: { value: '' }, dir: {value: ''}, trash: {type:'checkbox'} };
  const store = new Map();
  const filters = createColumnFilters({ notion:true, onChange:()=>{} });
  const state = createNotionState(store, controls, filters);
  const first = find('신규건'), second = find('콜링시트');
  state.restore(first);
  assert.deepEqual(filters.snapshot(), first.columns);
  filters.remove('callResult');
  Object.assign(controls.q, {value: '가상 검색어'});
  controls.dir.value = 'asc';
  controls.sort.value = 'targetName';
  state.capture(first, { id: 'M1' });
  state.restore(second);
  assert.equal(controls.q.value, '');
  assert.equal(controls.dir.value, 'desc');
  assert.equal(controls.sort.value, 'foundDate');
  assert.deepEqual(filters.snapshot(), {});
  controls.trash.checked = true;
  state.capture(second, null);
  const reload = createNotionState(store, controls, filters);
  assert.deepEqual(reload.restore(first), {id:'M1'});
  assert.equal(controls.q.value,'가상 검색어');
  assert.equal(controls.sort.value,'targetName');
  assert.equal(controls.dir.value,'asc');
  assert.equal(controls.trash.checked,false);
  assert.deepEqual(filters.snapshot(), {callStatus:first.columns.callStatus});
  assert.equal(reload.restore(first,true),null);
  assert.deepEqual(filters.snapshot(), first.columns);
  reload.restore(second);
  assert.equal(controls.trash.checked,true);
  reload.restore(find('미지정건'));
  assert.deepEqual(JSON.parse(filters.params().columns), {district:{exclude:false,values:[]}});
  filters.restore({district:{exclude:false,values:['']}});
  reload.capture(find('미지정건'), null);
  assert.deepEqual(filters.snapshot().district.values, ['']);
  reload.restore(find('미지정건'), true);
  assert.deepEqual(filters.snapshot().district.values, []);
});

test('노션 상담 주제 필터를 허용하고 기존 시트의 지원 열과 독립적으로 유지한다', () => {
  const initial = {consultTopic:{values:['합성'],exclude:false}};
  const notion = createColumnFilters({notion:true, initial});
  const standard = createColumnFilters({initial});
  assert.deepEqual(JSON.parse(notion.params().columns), initial);
  assert.deepEqual(standard.params(), {});
});

test('기본 보기의 이력 표시열은 콜링 결과 바로 뒤에 추가하고 기존 열 순서·너비를 유지한다',()=>{
  const columns=['callStatus','foundDate','callResult','targetName','introducerName','phone','district','sexCode','ageText',
    'residence','preferredPlace','notes','consultTopic','manpikConfirmedAt','manpikInfo','round-1','round-2','round-3','round-4','round-5','assignedUserName']
    .map(key=>({key}));
  for(const view of views){
    const before=notionColumnsFor(view,columns),after=notionColumnsFor(view,[...columns,{key:'history',label:'이력'}]);
    assert.deepEqual(after.filter(column=>column.key!=='history'),before,view.label);
    assert.equal(after.findIndex(column=>column.key==='history'),after.findIndex(column=>column.key==='callResult')+1,view.label);
    assert.equal(after.find(column=>column.key==='history').pixels,102);
  }
});

test('이전 사용자 보기에는 이력을 자동 추가하고 새 명시적 구성에서는 숨김·순서를 그대로 존중한다',()=>{
  const columns=['targetName','notes','callResult','round-1','history'].map(key=>({key}));
  const old={key:'custom-old',label:'이전',columnLayout:['notes','callResult','targetName','round-1']};
  assert.deepEqual(notionColumnsFor(old,columns).map(column=>column.key),['notes','callResult','history','targetName','round-1']);
  assert.deepEqual(notionColumnsFor({...old,columnLayoutVersion:2},columns).map(column=>column.key),old.columnLayout);
  assert.deepEqual(notionColumnsFor({...old,columnLayoutVersion:2,columnLayout:['history','targetName','callResult']},columns)
    .map(column=>column.key),['history','targetName','callResult']);
  assert.ok(!notionColumnsFor({...old,columnLayout:['notes','targetName']},columns).some(column=>column.key==='history'));
});

test('이력 표시열은 열 필터의 대상이 아니다',()=>{
  const filters=createColumnFilters({notion:true,onChange:()=>{}});
  assert.equal(filters.supports('history'),false);assert.equal(filters.button('history','이력'),null);
});
