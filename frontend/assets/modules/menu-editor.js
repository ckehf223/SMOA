import { menuPath, menuTree } from '../js/menu-layout.js';
import { icon, programIcon } from '../js/icons.js';
import { badge, clear, errorMessage, field, h, select } from '../js/ui.js';

const joinPath = (path, name) => path ? path + ' / ' + name : name;
const nodeKey = (node) => node.programId ? 'program:' + node.programId : 'group:' + node.path;

function branchPaths(group) {
  let path = '';
  return menuPath(group).map(name => (path = joinPath(path, name)));
}

function findNode(nodes, key) {
  for (const [index, node] of nodes.entries()) {
    if (nodeKey(node) === key) return { node, index, siblings: nodes };
    if (node.children) {
      const found = findNode(node.children, key);
      if (found) return found;
    }
  }
  return null;
}

function copyTree(nodes) {
  return nodes.map((node) => node.children ? { ...node, children: copyTree(node.children) } : { ...node });
}

function groupChoices(nodes) {
  return nodes.flatMap((node) => node.children ? [[node.path, node.path], ...groupChoices(node.children)] : []);
}

function layoutPayload(tree) {
  const groups = [];
  const placements = [];
  let sortOrder = 0;

  function visit(nodes, parent) {
    const names = new Set();
    for (const node of nodes) {
      sortOrder += 10;
      if (node.programId) {
        placements.push({ programId: node.programId, group: parent, sortOrder, name: node.editedName });
        continue;
      }
      const path = joinPath(parent, node.name);
      if (!node.name || node.name.includes('/') || path.length > 30) {
        throw new Error('그룹 이름에 / 문자를 사용할 수 없으며, 전체 경로는 30자 이하여야 합니다.');
      }
      if (names.has(node.name)) throw new Error('같은 위치에 동일한 그룹 이름이 있습니다.');
      names.add(node.name);
      groups.push({ path, sortOrder });
      visit(node.children, path);
    }
  }
  visit(tree, '');
  return { groups, placements };
}

export function menuEditor(ctx, programs, layout, { refresh, treeState, onSelect, setTabsBusy, addProgram, editProgramInfo }) {
  const positions = new Map(layout.placements.map((entry) => [entry.programId, entry]));
  const tree = menuTree(programs.map((item) => ({ ...item, ...positions.get(item.programId) })), layout.groups);
  const groups = groupChoices(tree);
  const first = findNode(tree, ctx.menuSelection)?.node || tree[0];
  for (const path of branchPaths(first?.path || first?.group)) treeState.expanded.add(path);
  const list = h('ul', { class: 'menu-edit-tree', role: 'list' });
  const editor = h('section', { class: 'panel menu-edit-fields', 'aria-labelledby': 'menu-edit-title' });
  const status = h('p', { class: 'error', role: 'alert', hidden: true });
  const viewport = h('div', { class: 'menu-edit-viewport' }, list);
  const rows = new Map();
  const expanders = new Map();
  let busy = false;
  let branchId = 0;

  const addGroup = h('button', { class: 'btn small', type: 'button' }, icon('plus'), '메뉴 그룹 추가');
  const addRoot = h('button', { class: 'btn small', type: 'button',
    onclick: event => addProgram('', event.currentTarget) }, icon('plus'), '최상위 프로그램 추가');
  const navigation = h('section', { class: 'panel menu-edit-navigation', 'aria-labelledby': 'menu-edit-tree-title' },
    h('h3', { id: 'menu-edit-tree-title', text: '메뉴 구조' }),
    h('div', { class: 'actions menu-edit-tools' }, addGroup, addRoot), viewport);
  const split = h('div', { class: 'menu-edit-layout' }, navigation, editor);

  async function submit(change) {
    if (busy) return;
    busy = true;
    split.inert = true;
    setTabsBusy(true);
    status.hidden = true;
    let saved = false;
    try {
      const draft = copyTree(tree);
      const selection = change(draft);
      await ctx.api.patch('/api/admin/menu-layout', layoutPayload(draft));
      saved = true;
      ctx.toast('메뉴 배치를 저장했습니다.', 'ok');
      await ctx.refreshMenus?.();
      await refresh(selection, true);
    } catch (error) {
      status.textContent = saved ? '메뉴를 다시 불러오지 못했습니다. 페이지를 새로고침해 주세요.' : errorMessage(error);
      status.hidden = false;
    } finally {
      busy = false;
      split.inert = false;
      setTabsBusy(false);
    }
  }

  function childrenOf(nodes, path) {
    return path ? findNode(nodes, 'group:' + path).node.children : nodes;
  }

  function markSelected(key) {
    list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    rows.get(key)?.setAttribute('aria-pressed', 'true');
  }

  function showForm(node, { path, summary, controls, save, remove, extra }, focus) {
    status.hidden = true;
    const heading = h('h3', { id: 'menu-edit-title', text: node?.name || '메뉴 그룹 추가', tabindex: -1 });
    const back = h('button', { type: 'button', class: 'btn small menu-edit-back', onclick: () => {
      for (const ancestor of branchPaths(path)) expanders.get(ancestor)?.(true);
      (rows.get(node && nodeKey(node)) || addGroup).focus();
    } }, icon('back'), '메뉴 구조로');
    clear(editor).append(back, h('header', { class: 'menu-edit-header' },
      h('span', { class: 'menu-edit-symbol' }, node?.programId ? programIcon(node.programId) : icon('flow')),
      h('div', { class: 'menu-edit-title-block' }, heading, h('p', { class: 'muted', text: path || '최상위' })), summary),
    status,
    h('form', { class: 'menu-edit-form',
      onsubmit: (event) => {
        event.preventDefault();
        void submit(save);
      },
    }, h('div', { class: 'menu-edit-form-fields' }, controls), h('div', { class: 'actions' },
      h('button', { type: 'submit', class: 'btn primary small', text: '저장' }),
      extra, remove && h('button', { type: 'button', class: 'btn small', text: '빈 그룹 삭제', onclick: () => submit(remove) }))),
    node && orderControls(node));
    if (focus) heading.focus();
  }

  function orderControls(node) {
    const key = nodeKey(node);
    const { index, siblings } = findNode(tree, key);
    const buttons = [-1, 1].map((delta) => h('button', {
      class: 'btn small', type: 'button', disabled: index + delta < 0 || index + delta >= siblings.length,
      onclick: () => submit((draft) => {
        const position = findNode(draft, key);
        const other = position.index + delta;
        [position.siblings[position.index], position.siblings[other]] = [position.siblings[other], position.siblings[position.index]];
        return key;
      }),
    }, icon(delta < 0 ? 'up' : 'down'), delta < 0 ? '위로 이동' : '아래로 이동'));
    return h('div', { class: 'menu-edit-order' },
      h('p', {}, h('strong', { text: '표시 순서' }), h('span', { class: 'muted', text: `${index + 1} / ${siblings.length}` })),
      h('div', { class: 'actions' }, buttons));
  }

  function editGroup(node, focus = false) {
    const key = node ? nodeKey(node) : null;
    markSelected(key);
    const oldParent = node ? menuPath(node.path).slice(0, -1).join(' / ') : '';
    const name = h('input', { type: 'text', value: node?.name || '', maxlength: 30, required: true });
    const parents = groups.filter(([path]) => !path.includes('/')
      && path !== node?.path && !node?.children.some((entry) => entry.children));
    const parent = select([['', '최상위'], ...parents], oldParent);
    showForm(node, {
      path: oldParent,
      summary: node && h('span', { class: 'muted menu-edit-child-count', text: `하위 메뉴 ${node.children.length}개` }),
      controls: [field('그룹 이름', name), field('상위 그룹', parent)],
      save: (draft) => {
        const label = name.value.trim();
        const next = node ? findNode(draft, key) : null;
        if (next) {
          next.node.name = label;
          if (oldParent !== parent.value) {
            const destination = childrenOf(draft, parent.value);
            next.siblings.splice(next.index, 1);
            destination.push(next.node);
          }
        } else {
          childrenOf(draft, parent.value).push({ name: label, children: [] });
        }
        return 'group:' + joinPath(parent.value, label);
      },
      remove: node && !node.children.length ? (draft) => {
        const { siblings, index } = findNode(draft, key);
        siblings.splice(index, 1);
        return oldParent ? 'group:' + oldParent : null;
      } : null,
      extra: node && h('button', { class: 'btn small', type: 'button',
        onclick: event => addProgram(node.path, event.currentTarget) }, icon('plus'), '이 그룹에 프로그램 추가'),
    }, focus);
  }

  function editProgram(node, focus = false) {
    const key = nodeKey(node);
    markSelected(key);
    const name = h('input', { type: 'text', value: node.name, maxlength: 50, required: true });
    const parent = select([['', '최상위 독립 메뉴'], ...groups], node.group);
    showForm(node, {
      path: node.group,
      summary: badge(node.active ? '사용' : '비활성', node.active ? 'ok' : 'warn'),
      controls: [field('메뉴 이름', name), field('상위 그룹', parent)],
      save: (draft) => {
        const next = findNode(draft, key);
        const label = name.value.trim();
        if (!label) throw new Error('메뉴 이름을 입력해 주세요.');
        if (label !== node.name) next.node.editedName = label;
        if ((node.group || '') !== parent.value) {
          next.siblings.splice(next.index, 1);
          childrenOf(draft, parent.value).push(next.node);
        }
        return key;
      },
      extra: h('button', { class: 'btn small', type: 'button',
        onclick: event => editProgramInfo(node.programId, event.currentTarget) }, icon('edit'), '프로그램 정보 수정'),
    }, focus);
    editor.append(h('dl', { class: 'menu-edit-program-info' },
      [['프로그램 ID', node.programId], ['모듈', node.moduleId], ['페이지 경로', node.pagePath]].map(([label, value]) =>
        h('div', {}, h('dt', { text: label }), h('dd', { text: value || '—' })))));
  }

  function choose(node, focus) {
    onSelect(nodeKey(node));
    if (node.programId) editProgram(node, focus);
    else editGroup(node, focus);
  }

  function renderRows(nodes) {
    return nodes.map((node) => {
      const key = nodeKey(node);
      const isGroup = Boolean(node.children);
      const branch = node.children?.length ? h('ul', {
        class: 'menu-edit-children', id: 'menu-edit-branch-' + ++branchId, role: 'list',
      }, renderRows(node.children)) : null;
      const toggle = branch && h('button', {
        class: 'menu-edit-toggle', type: 'button', 'aria-controls': branch.id,
        onclick: () => toggleBranch(branch.hidden),
      }, icon('chevron'));

      function toggleBranch(expanded) {
        branch.hidden = !expanded;
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('aria-label', node.path + (expanded ? ' 접기' : ' 펼치기'));
        if (expanded) treeState.expanded.add(node.path);
        else treeState.expanded.delete(node.path);
      }

      if (branch) {
        expanders.set(node.path, toggleBranch);
        toggleBranch(treeState.expanded.has(node.path));
      }
      const entry = h('button', {
        class: isGroup ? 'menu-edit-node menu-edit-group' : 'menu-edit-node', type: 'button', 'data-menu-node': key,
        'aria-pressed': 'false', onclick: () => {
          if (branch?.hidden) toggleBranch(true);
          choose(node, true);
        },
      }, isGroup ? icon('flow') : programIcon(node.programId), h('span', { class: 'menu-edit-name', text: node.name }),
      !isGroup && !node.active ? badge('비활성', 'warn') : null);
      rows.set(key, entry);
      return h('li', {}, h('div', { class: 'menu-edit-row' }, toggle || h('span', { 'aria-hidden': 'true' }), entry), branch);
    });
  }

  addGroup.addEventListener('click', () => editGroup(null, true));
  list.append(...(tree.length ? renderRows(tree) : [h('li', { class: 'muted menu-edit-empty', text: '등록된 메뉴가 없습니다.' })]));
  viewport.addEventListener('scroll', () => { treeState.scrollTop = viewport.scrollTop; });
  requestAnimationFrame(() => { if (viewport.isConnected) viewport.scrollTop = treeState.scrollTop; });
  if (first) choose(first);
  else editGroup(null);
  return split;
}
