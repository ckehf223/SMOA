// Saved views differ in column order, visible properties and widths. Keep these
// defaults separate from the user's own per-view column resizing and pinning.
const main = {
  callStatus: 100, foundDate: 100, callResult: 100, targetName: 137, introducerName: 103,
  phone: 139, district: 100, sexCode: 100, ageText: 106, residence: 113, preferredPlace: 106,
  notes: 222, consultTopic: 100, manpikConfirmedAt: 100, manpikInfo: 106,
  'round-1': 123, 'round-2': 128, 'round-3': 123, 'round-4': 200, 'round-5': 200,
};
const districtWidths = [
  [177, 432], [158, 534], [147, 111], [136, 341], [147, 364],
  [161, 111], [147, 111], [173, 111], [173, 111], [173, 111],
];
const roundWidths = [
  { callResult: 106, targetName: 166, phone: 125, district: 200, residence: 127, notes: 121, manpikConfirmedAt: 135,
    manpikInfo: 111, 'round-1': 200 },
  { callResult: 110, targetName: 178, phone: 117, residence: 147, notes: 800, manpikConfirmedAt: 133,
    manpikInfo: 156, 'round-2': 125, 'round-3': 129 },
  { callResult: 101, targetName: 166, phone: 119, residence: 110, notes: 200, manpikConfirmedAt: 137,
    manpikInfo: 186, 'round-1': 200, 'round-2': 200, 'round-3': 200, 'round-4': 200 },
];

function layout(view) {
  let widths = { ...main };
  const before = (key, next) => {
    const entries = Object.entries(widths).filter(([name]) => name !== key);
    entries.splice(entries.findIndex(([name]) => name === next), 0, [key, widths[key]]);
    widths = Object.fromEntries(entries);
  };
  if (view.key === 'all') before('phone', 'introducerName');
  if (view.key === 'all' || view.key.startsWith('recall-')) return widths;
  if (view.key === 'manpik') {
    const { residence, notes, ...first } = Object.fromEntries(Object.entries(widths).slice(0, 15));
    return { ...first, introducerName: 100, consultTopic: 124 };
  }
  delete widths['round-5'];
  delete widths.consultTopic;
  if (view.key === 'new') {
    before('introducerName', 'targetName');
    before('ageText', 'district');
    delete widths['round-4'];
    return { ...widths, targetName: 178, residence: 141, notes: 170, manpikConfirmedAt: 128,
      manpikInfo: 138 };
  }
  if (view.key === 'unassigned') {
    before('callResult', 'notes');
    delete widths.preferredPlace;
    before('district', 'targetName');
    before('introducerName', 'targetName');
    delete widths['round-4'];
    return { ...widths, foundDate: 170, targetName: 147, notes: 111 };
  }
  if (view.key.startsWith('round-')) {
    const round = Number(view.key.slice(6));
    before('introducerName', 'targetName');
    if (round === 4) before('ageText', 'sexCode');
    else before('ageText', 'phone');
    if (round !== 1) delete widths.district;
    for (const name of Object.keys(widths)) if (name.startsWith('round-')) delete widths[name];
    return { ...widths, ageText: 100, preferredPlace: 200, ...roundWidths[Math.min(3, round) - 1] };
  }
  const district = Number(/^(\d+)\s*구역/.exec(view.label)?.[1]);
  if (!districtWidths[district - 1]) return main;
  if (district === 1) {
    widths.consultTopic = 200;
    before('consultTopic', 'manpikConfirmedAt');
  }
  if (district === 4 || district >= 6) before('phone', 'introducerName');
  if (district === 4) widths.introducerName = 100;
  [widths.targetName, widths.notes] = districtWidths[district - 1];
  return widths;
}

// 점 여섯 개 버튼은 항상 맨 앞에 두고 휴대폰의 이름 위치와 저장한 속성 순서는 유지한다.
export function withSheetManagement(view, columns, management, narrow) {
  if (!management.length) return columns;
  const name = columns.find(column => column.key === 'targetName');
  if (!narrow || view.columnLayout?.length || !name) return [...management, ...columns];
  return [...management, name, ...columns.filter(column => column !== name)];
}

// 맨 끝의 관리 열을 제외하고 첫 칸을 비운다. 선택 칸도 다른 속성과 같이 한 칸 이동한다.
export function migrateRowMenuLayout(saved, count) {
  const order = saved?.order;
  if (!Array.isArray(order) || order.length !== count || new Set(order).size !== count
      || !order.every(i => Number.isInteger(i) && i >= 0 && i < count)) return null;
  const move = entries => Object.fromEntries(Object.entries(entries || {})
    .filter(([i])=>Number.isInteger(Number(i)) && i >= 0 && i < count-1)
    .map(([i,width])=>[Number(i)+1, width]));
  return {order:[0, ...order.filter(i=>i !== count-1).map(i=>i+1)],
    widths:move(saved.widths), adjustments:move(saved.adjustments)};
}

// 배분 표는 맨 앞 선택 칸을 포함한 기존 순서와 너비를 유지하고, 맨 뒤에 관리 열을 하나 더 둔다.
export function appendManagementColumn(saved, previousCount) {
  const order = saved?.order;
  if (!Array.isArray(order) || order.length !== previousCount || new Set(order).size !== previousCount
      || !order.every(index => Number.isInteger(index) && index >= 0 && index < previousCount)) return null;
  return { ...saved, order: [...order, previousCount] };
}

// 이전 표는 첫 열이 관리였다. 인덱스로 저장된 너비와 순서도 같은 속성을 따라 이동한다.
export function moveManagementLast(saved, count) {
  const next = index => Number(index) === 0 ? count - 1 : Number(index) - 1;
  const remap = values => Object.fromEntries(Object.entries(values || {})
    .filter(([key]) => Number.isInteger(Number(key)) && key >= 0 && key < count)
    .map(([key, value]) => [next(key), value]));
  const order = saved?.order;
  if (!Array.isArray(order) || order.length !== count || new Set(order).size !== count
      || !order.every(index => Number.isInteger(index) && index >= 0 && index < count)) return null;
  return { order: [...order.filter(index => index !== 0).map(next), count - 1],
    widths: remap(saved.widths), adjustments: remap(saved.adjustments) };
}

export function notionColumnsFor(view, columns) {
  const available = new Map(columns.filter(column => column.key !== 'assignedUserName').map(column => [column.key, column]));
  const withHistory = keys => {
    const ordered=[...keys];
    const result=ordered.indexOf('callResult');
    if(available.has('history')&&result>=0&&!ordered.includes('history'))ordered.splice(result+1,0,'history');
    return ordered;
  };
  if (Array.isArray(view.columnLayout) && view.columnLayout.length) {
    const defaults = layout(view);
    const keys=[...new Set(view.columnLayout)].filter(key => available.has(key));
    return (view.columnLayoutVersion===2?keys:withHistory(keys))
      .map(key => ({ ...available.get(key), pixels: key==='history'?102:defaults[key] || main[key] || 130 }));
  }
  const defaults=layout(view);
  return withHistory(Object.keys(defaults).filter(key=>available.has(key)))
    .map(key => ({ ...available.get(key), pixels:key==='history'?102:defaults[key] }));
}

const colors = {
  '0차': 'yellow', '1차': 'orange', '2차': 'red', '3차': 'purple',
  '만남픽스': 'yellow', '재콜링 요청': 'green', '부재': 'green', '다른 번호': 'red', '비합': 'red',
  '거절': 'red', '차단': 'red', '구역자체콜링': 'brown', '수능': 'green', '문자티엠': 'blue',
  '장기건': 'pink', '회신기다리는중': 'blue', '차후 재콜링': 'purple', '확인필요': 'gray',
};
export function notionColor(value) {
  if (Object.hasOwn(colors, value)) return colors[value];
  if (/거절|비합|^여$/.test(value || '')) return 'red';
  if (/부재|천호/.test(value || '')) return 'green';
  if (/만픽|만남픽스|잠실/.test(value || '')) return 'yellow';
  if (/재통화|멘탈/.test(value || '')) return 'orange';
  if (/^남$|아이덴티티/.test(value || '')) return 'blue';
  if (/건대|아우라/.test(value || '')) return 'purple';
  return 'gray';
}

const excluded = ['차단', '비합', '거절', '다른 번호'];
const recallExcluded = ['만남픽스', '만픽', ...excluded, '구역자체콜링', '수능', '장기건', '문자티엠', '회신기다리는중', '차후 재콜링'];
const include = (...values) => ({ exclude: false, values });
const except = (...values) => ({ exclude: true, values });

export function notionViews(districts) {
  const fourthDistricts = districts.filter(([, label]) => /^4구역(?:\s|$)/.test(label)).map(([value]) => value);
  // The saved text condition matches a literal district name. A blank district
  // is a different value, so an empty set of matching names must match no rows.
  const unassigned = districts.filter(([, label]) => label.includes('미지정')).map(([value]) => value);
  return [
    { key: 'all', label: '콜링시트' },
    { key: 'new', label: '신규건', columns: { callStatus: include('NEW'), callResult: include('') } },
    ...districts.map(([value, label]) => ({ key: 'district-' + value, label, columns: { district: include(value) } })),
    ...[1, 2, 3, 4].map(round => ({
      key: 'round-' + round, label: round + '차콜링',
      columns: {
        callStatus: include(round + '차'),
        ...([2, 3].includes(round) && { 'round-1': except('') }),
        ...(round === 3 && { 'round-2': except('') }),
        ...(round === 3 && fourthDistricts.length && { district: except(...fourthDistricts) }),
        ...(round < 4 && { callResult: except(...excluded) }),
      },
    })),
    { key: 'unassigned', label: '미지정건', columns: { district: include(...unassigned) } },
    { key: 'manpik', label: '만픽건', columns: { callResult: include('만남픽스', '만픽') } },
    ...districts.filter(([, label]) => /^(2|9|10)구역(?:\s|$)/.test(label)).map(([value, label]) => ({
      key: 'recall-' + value, label: label + ' 재콜링세팅',
      columns: {
        district: include(value),
        callResult: except(...recallExcluded, ...(label.startsWith('2구역') ? ['다음주 재콜링'] : [])),
        ...(label.startsWith('10구역') ? { callStatus: include('5차') } : { callStatus: include('4차'), 'round-5': include('') }),
      },
    })),
  ];
}

// A tab's filters never implicitly replace the filters in another tab. The
// in-memory view state belongs to this account and this program only.
export function createNotionState(store, controls, headerFilters) {
  const storageKey = 'notion-queries-v1';
  const queries = new Map(Object.entries(store?.get(storageKey, {}) || {}));
  const defaults = { sort: 'foundDate', dir: 'desc', roundState: 'has' };
  const snapshot = member => ({ query: Object.fromEntries(Object.entries(controls)
    .map(([key, control]) => [key, control.type === 'checkbox' ? control.checked : control.value])),
    columns: headerFilters.snapshot(), member });
  return {
    snapshot,
    capture(view, member) {
      queries.set(view.key, {...snapshot(member),sharedRevision:view.sharedRevision || null});
      store?.set(storageKey, Object.fromEntries(queries));
    },
    restore(view, reset = false) {
      const remembered = reset ? undefined : queries.get(view.key);
      // A published shared view replaces an older session snapshot when its server revision changes.
      const saved = view.shared && remembered?.sharedRevision !== view.sharedRevision ? view.saved : remembered || view.saved;
      for (const [key, control] of Object.entries(controls)) {
        if (control.options && control.querySelectorAll) {
          for (const option of control.querySelectorAll('[data-notion-shared-condition]')) option.remove();
        }
        const value = saved?.query?.[key];
        if (control.type === 'checkbox') {
          control.checked = value === true;
          continue;
        }
        const textValid = typeof value === 'string' && value.length <= (control.maxLength > 0 ? control.maxLength : 4000);
        if (view.shared && textValid && value && control.options && ![...control.options].some(option => option.value === value)
            && control.ownerDocument && control.append) {
          const option = control.ownerDocument.createElement('option');
          option.value=value;option.textContent='공용 보기 조건';option.disabled=true;
          option.setAttribute('data-notion-shared-condition','');control.append(option);
        }
        const valid = textValid && (!control.options || [...control.options].some(option => option.value === value));
        control.value = valid ? value : defaults[key] || '';
      }
      headerFilters.restore(saved?.columns ?? view.columns);
      return saved?.member?.id ? saved.member : null;
    },
  };
}

export { createNotionViewLibrary, loadNotionViewLibrary } from './calling-notion-preferences.js';
