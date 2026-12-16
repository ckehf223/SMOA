// identity 모듈: 프로그램 관리(programs) / 권한 패키지 관리(permissions) / 사용자 관리(users). 총관리자 전용 화면이다.
// 모든 값은 /api/admin/** 로 저장되며(서버가 총관리자 시스템 패키지인지 다시 검사한다) 가상 응답으로 성공을 흉내내지 않는다.
import { badge, clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { menuEditor } from './menu-editor.js';
import { icon } from '../js/icons.js';
import { mountPackages } from './permission-packages.js';
import { mobileRecordList } from './mobile-record-list.js';
import { preserveScrollPosition, preserveScrollDuring } from '../js/scroll-position.js';

const ACTION_LABEL = { access: '접근', read: '조회', write: '저장', export: '내보내기' };
const normalize = (value) => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('ko-KR');
export async function mount(ctx) {
  const views = { programs: mountPrograms, permissions: mountPackages, users: mountAccounts };
  const view = views[ctx.programId];
  if (!view) {
    ctx.container.append(notice('warn', '이 프로그램의 화면이 아직 없습니다.'));
    return;
  }
  const href = '/assets/css/identity-admin.css';
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
  ctx.container.classList.add('identity-admin');
  const loading = notice('info', '관리 항목을 불러오는 중입니다.');
  ctx.container.append(loading);
  try { await view(ctx); }
  finally { loading.remove(); }
}

function managementList({ rows, fields, columns, state, entity, add, groupOptions, memory }) {
  add.prepend(icon('plus'));
  const searchLabel = entity + ' 검색';
  const search = h('input', { type: 'search', value: state.search, 'aria-label': searchLabel,
    placeholder: entity === '계정' ? '로그인 ID, 표시명, 패키지' : '이름, ID, 메뉴 경로' });
  const active = select([['', '전체 상태'], ['active', '사용'], ['inactive', '비활성']], state.active,
    { 'aria-label': '상태 필터' });
  const group = groupOptions ? select([['', '전체 패키지'], ...groupOptions], state.group,
    { 'aria-label': '패키지 필터' }) : null;
  const count = h('p', { class: 'muted identity-search-count', role: 'status' });
  const list = h('div');
  let currentGrid;
  function renderList() {
    state.search = search.value;
    state.active = active.value;
    state.group = group?.value;
    const terms = normalize(state.search).split(/\s+/u).filter(Boolean);
    const found = rows.filter((row) => {
      const text = fields(row).map(normalize).join(' ');
      return terms.every((term) => text.includes(term))
        && (!state.active || row.active === (state.active === 'active'))
        && (!state.group || (row.packageIds || [row.packageId]).includes(state.group));
    });
    count.textContent = `${found.length.toLocaleString('ko-KR')}${entity === '계정' ? '개' : '건'} / 전체 ${rows.length.toLocaleString('ko-KR')}${entity === '계정' ? '개' : '건'}`;
    const grid = table(columns, found, rows.length ? '검색 조건에 해당하는 항목이 없습니다.' : `등록된 ${entity}이 없습니다.`);
    grid.classList.add('identity-list');
    mobileRecordList(grid, 0);
    if (currentGrid) {
      // Keep the header grid and paging controller mounted across list changes.
      currentGrid.querySelector('tbody').replaceChildren(...grid.querySelector('tbody').childNodes);
    } else {
      currentGrid = grid;
      list.append(grid);
    }
  }
  search.addEventListener('input', renderList);
  active.addEventListener('change', renderList);
  group?.addEventListener('change', renderList);
  memory?.bind('identity.filters', { search, active, ...(group ? { group } : {}) });
  renderList();
  const directory = h('section', { class: 'identity-directory', 'aria-label': entity + ' 목록' },
    h('div', { class: 'panel identity-search', role: 'search', 'aria-label': entity + ' 목록 검색' },
      field(searchLabel, search), field('상태', active), group ? field('권한 패키지', group) : null, add),
    count, list);
  directory.updateRows = (next) => { rows = next; renderList(); };
  return directory;
}

function managementDialog(ctx, trigger, { title, controls, submitLabel = '저장', task, success, done }) {
  let busy = false;
  const status = h('div');
  const submit = h('button', { class: 'btn primary', type: 'submit', text: submitLabel });
  const fields = h('fieldset', { class: 'identity-dialog-fields' }, controls,
    h('div', { class: 'actions identity-dialog-actions' }, submit,
      h('button', { type: 'button', class: 'btn', text: '취소', onclick: () => dialog.close() })));
  const form = h('form', { onsubmit: async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    fields.disabled = true;
    submit.textContent = '처리 중…';
    clear(status);
    try {
      await task();
    } catch (error) {
      status.append(notice('error', errorMessage(error)));
      busy = false;
      fields.disabled = false;
      submit.textContent = submitLabel;
      submit.focus();
      return;
    }
    await preserveScrollPosition(ctx.container, async () => {
      dialog.close();
      ctx.toast(success, 'ok');
      try { await done(); }
      catch (error) { ctx.toast(errorMessage(error), 'error'); }
    });
  } }, fields, status);
  const dialog = h('dialog', { class: 'panel identity-dialog', 'aria-labelledby': 'identity-dialog-title',
    oncancel: (event) => { if (busy) event.preventDefault(); },
    onclose: () => {
      dialog.remove();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    } },
  h('h3', { id: 'identity-dialog-title', text: title }), form);
  ctx.container.append(dialog);
  dialog.showModal();
  fields.querySelector('input:not([disabled]), select')?.focus();
}

// ---------------------------------------------------------------- 프로그램 관리
async function mountPrograms(ctx) {
  const root = ctx.container;
  const previousView = ctx.viewState?.get('identity.view', 'layout');
  let view = ['layout', 'programs'].includes(previousView) ? previousView : 'layout';
  let menuSelection = null;
  let renderId = 0;
  const listState = { search: '', active: '' };
  const treeState = { expanded: new Set(), scrollTop: 0 };
  function render(...args) {
    return preserveScrollPosition(root, () => renderData(...args));
  }

  async function renderData(selection = menuSelection, focusMenu = false) {
    const id = ++renderId;
    menuSelection = selection;
    const [programs, layout, modules] = await Promise.all([
      ctx.api.get('/api/admin/programs'),
      ctx.api.get('/api/admin/menu-layout'),
      ctx.api.get('/api/admin/modules'),
    ]);
    if (id !== renderId) return;
    clear(root);
    const tab = (key, label) => h('button', {
      class: view === key ? 'btn primary small' : 'btn small', type: 'button',
      'aria-pressed': String(view === key),
      onclick: async () => {
        if (view === key) return;
        const previousView = view;
        view = key;
        ctx.viewState?.set('identity.view', key);
        try {
          await renderData();
          root.querySelector('.menu-edit-tabs button[aria-pressed="true"]')?.focus({ preventScroll: true });
        } catch (error) {
          if (view === key) { view = previousView; ctx.viewState?.set('identity.view', previousView); }
          ctx.toast(errorMessage(error), 'error');
        }
      },
    }, icon(key === 'layout' ? 'flow' : 'file'), label);
    const tabs = h('div', { class: 'actions menu-edit-tabs', role: 'group', 'aria-label': '관리 화면 선택' },
      tab('layout', '메뉴 배치'), tab('programs', '프로그램 정보'));
    root.append(tabs);
    if (view === 'layout') {
      root.append(menuEditor({ ...ctx, menuSelection }, programs, layout, {
        refresh: render,
        treeState,
        onSelect: (key) => { menuSelection = key; },
        setTabsBusy: (busy) => { for (const tabButton of tabs.children) tabButton.disabled = busy; },
        addProgram: (group, trigger) => showForm(null, trigger, group),
        editProgramInfo: (id, trigger) => showForm(programs.find((program) => program.programId === id), trigger),
      }));
      if (focusMenu) root.querySelector('#menu-edit-title')?.focus({ preventScroll: true });
      return;
    }
    const placement = new Map(layout.placements.map((item) => [item.programId, item]));
    root.append(h('details', { class: 'panel identity-help' }, h('summary', { text: '프로그램 등록 준비' }),
      h('p', { text: '백엔드 ModulesConfig와 프런트엔드 modules.js에 모듈을 등록하고 frontend/pages에 페이지를 추가하세요. 프로그램 ID는 등록 후 변경할 수 없습니다.' })),
    managementList({ entity: '프로그램', rows: programs, state: listState, memory: ctx.viewState,
      fields: (p) => [p.programId, p.name, p.moduleId, p.pagePath, placement.get(p.programId)?.group || '최상위'],
      add: h('button', { class: 'btn primary identity-add', type: 'button', text: '프로그램 등록',
        onclick: (event) => showForm(null, event.currentTarget) }),
      columns: [
        { label: '이름', key: 'name' }, { label: 'ID', key: 'programId' },
        { label: '메뉴 경로', render: (p) => placement.get(p.programId)?.group || '최상위' },
        { label: '모듈', key: 'moduleId' }, { label: '페이지', key: 'pagePath' },
        { label: '동작', render: (p) => ['access', ...p.actions].map((a) => ACTION_LABEL[a]).join(', ') },
        { label: '순서', render: (p) => placement.get(p.programId)?.sortOrder ?? p.sortOrder },
        { label: '상태', render: (p) => h('span', {}, badge(p.active ? '사용' : '비활성', p.active ? 'ok' : 'error'), ' ',
          badge(p.moduleConnected ? '데이터 연결' : '연결 준비 중', p.moduleConnected ? 'ok' : 'warn')) },
        { label: '관리', render: (p) => h('button', { class: 'btn small', type: 'button', text: '수정',
          'aria-label': p.name + ' 수정', onclick: (event) => showForm(p, event.currentTarget) }) },
      ] }));

    function showForm(program, trigger, group = '') {
      const editing = Boolean(program);
      const id = h('input', { type: 'text', maxlength: 64, value: program?.programId || '', disabled: editing });
      const name = h('input', { type: 'text', maxlength: 50, value: program?.name || '' });
      const page = h('input', { type: 'text', maxlength: 100, value: program?.pagePath || '/pages/' });
      const moduleSel = select(modules.map((m) => [m.moduleId, `${m.moduleId} — ${m.title}`]), program?.moduleId);
      const active = h('input', { type: 'checkbox', checked: program ? program.active : true, disabled: program?.superAdminOnly });
      const actionBoxes = ['read', 'write', 'export'].map((a) => h('input', {
        type: 'checkbox', value: a, checked: program ? program.actions.includes(a) : a === 'read',
      }));
      managementDialog(ctx, trigger, { title: editing ? `프로그램 수정 · ${program.name}` : '프로그램 등록',
        controls: [
          !editing && view === 'layout' ? h('p', { class: 'muted', text: '추가 위치 · ' + (group || '최상위') }) : null,
          h('div', { class: 'grid2' }, field('프로그램 ID', id), field('이름', name),
            field('페이지 경로', page), field('모듈', moduleSel)),
          h('div', { class: 'check-list' },
            ['read', 'write', 'export'].map((a, i) => h('label', {}, actionBoxes[i], ` ${ACTION_LABEL[a]}`)),
            h('label', {}, active, ' 사용(활성)')),
        ],
        task: async () => {
          const actions = actionBoxes.filter((b) => b.checked).map((b) => b.value);
          const body = { name: name.value, pagePath: page.value, moduleId: moduleSel.value, actions, active: active.checked };
          if (editing) await ctx.api.patch(`/api/admin/programs/${encodeURIComponent(program.programId)}`, body);
          else await ctx.api.post('/api/admin/programs', { programId: id.value.trim(), group, category: 'BUSINESS', ...body });
        }, success: '프로그램을 저장했습니다.', done: async () => {
          const inLayout = view === 'layout';
          await render(inLayout ? 'program:' + (program?.programId || id.value.trim()) : menuSelection, inLayout);
          root.querySelector('input[type="search"]')?.focus({ preventScroll: true });
          await ctx.refreshMenus?.();
        },
      });
    }
  }
  await render();
}

// ---------------------------------------------------------------- 사용자 관리
async function mountAccounts(ctx) {
  const root = ctx.container;
  const listState = { search: '', active: '', group: '' };
  const pendingOtp = new Set();
  const pendingDelete = new Set();
  const afterSave = async () => {
    await render();
    root.querySelector('input[type="search"]')?.focus({ preventScroll: true });
  };

  function render() {
    return preserveScrollPosition(root, renderData);
  }

  async function renderData() {
    const [accounts, packages, otpPolicy] = await Promise.all([
      ctx.api.get('/api/admin/accounts'),
      ctx.api.get('/api/admin/packages'),
      ctx.api.get('/api/auth/otp-policy').catch(() => null),
    ]);
    const otpRequired = otpPolicy?.required === true;
    const otpColumn = otpRequired && accounts.some((account) => typeof account.otpEnrolled === 'boolean')
      ? [{ label: 'OTP', render: (account) => badge(account.otpEnrolled ? '등록 완료' : '등록 대기', account.otpEnrolled ? 'ok' : 'warn') }]
      : [];
    const assignable = packages.filter((p) => p.active);
    const groups = new Map(packages.map((item) => [item.packageId, item.name]));
    for (const account of accounts) for (const pkg of account.packages || [{ packageId: account.packageId, name: account.packageName }])
      if (!groups.has(pkg.packageId)) groups.set(pkg.packageId, pkg.name);
    const directory = managementList({ entity: '계정', rows: accounts, state: listState, memory: ctx.viewState,
      fields: (a) => [a.username, a.displayName, a.packageName],
      groupOptions: [...groups],
      add: h('button', { class: 'btn primary identity-add', type: 'button', text: '계정 추가',
        onclick: (event) => showForm(null, event.currentTarget) }),
      columns: [
        { label: '로그인 ID', key: 'username' }, { label: '표시명', key: 'displayName' },
        { label: '권한 패키지', key: 'packageName' },
        { label: '상태', render: (a) => h('span', {}, badge(a.active ? '사용' : '비활성', a.active ? 'ok' : 'error'),
          a.passwordChangeRequired ? [' ', badge('비밀번호 변경 대기', 'warn')] : null) },
        ...otpColumn,
        { label: '관리', render: (a) => h('div', { class: 'actions' },
          h('button', { class: 'btn small', type: 'button', text: '수정', 'aria-label': a.username + ' 수정',
            onclick: (event) => showForm(a, event.currentTarget) }),
          h('button', { class: 'btn small', type: 'button', text: '비밀번호 초기화', 'aria-label': a.username + ' 비밀번호 초기화',
            onclick: (event) => showReset(a, event.currentTarget) }),
          h('button', { class: 'btn small danger', type: 'button', text: '삭제', 'aria-label': a.username + ' 삭제',
            disabled: a.id === ctx.me?.accountId || a.username.toLowerCase() === 'admin' || pendingDelete.has(a.id),
            title: a.id === ctx.me?.accountId ? '본인 계정은 삭제할 수 없습니다.' : a.username.toLowerCase() === 'admin' ? '최종 관리자 계정은 보호됩니다.' : '기존 업무 기록은 보존됩니다.',
            onclick: (event) => removeAccount(a, event.currentTarget) }),
          otpRequired && a.active && a.otpEnrolled !== true && a.id !== ctx.me?.accountId
            ? h('button', {
              class: 'btn small', type: 'button', text: 'OTP 등록 키 발급',
              'aria-label': a.username + ' OTP 등록 키 발급', 'data-otp-account': a.id, disabled: pendingOtp.has(a.id),
              onclick: (event) => issueOtpKey(a, event.currentTarget),
            })
            : null) },
      ] });
    clear(root).append(directory);

    async function removeAccount(account, trigger) {
      if (pendingDelete.has(account.id) || !confirmAction(`${account.username} (${account.displayName}) 계정을 삭제할까요?\n로그인과 기존 세션이 종료되며, 작성한 업무 기록은 보존됩니다.`)) return;
      pendingDelete.add(account.id);
      trigger.disabled = true;
      try {
        await ctx.api.del(`/api/admin/accounts/${encodeURIComponent(account.id)}`);
        ctx.toast('계정을 삭제했습니다.', 'ok');
        const index = accounts.findIndex((item) => item.id === account.id);
        if (index !== -1) accounts.splice(index, 1);
        preserveScrollDuring(root, () => directory.updateRows(accounts));
        root.querySelector('input[type="search"]')?.focus({ preventScroll: true });
      } catch (error) {
        ctx.toast(errorMessage(error), 'error');
      } finally {
        pendingDelete.delete(account.id);
        if (trigger.isConnected) trigger.disabled = false;
      }
    }

    async function issueOtpKey(account, trigger) {
      if (pendingOtp.has(account.id) || !confirmAction(`${account.username} 계정의 OTP 등록 키를 발급하시겠습니까?`)) return;
      pendingOtp.add(account.id);
      trigger.disabled = true;
      try {
        const issued = await ctx.api.post(`/api/admin/accounts/${encodeURIComponent(account.id)}/otp`);
        if (!root.isConnected) return;
        if (typeof issued?.secret !== 'string' || !/^[A-Z2-7]{16,128}$/.test(issued.secret)) {
          throw new Error('OTP 등록 키를 확인할 수 없습니다.');
        }
        showOtpKey(root, account.username, issued.secret, trigger.isConnected ? trigger : root.querySelector('input[type="search"]'));
      } catch (error) {
        ctx.toast(errorMessage(error), 'error');
      } finally {
        pendingOtp.delete(account.id);
        trigger.disabled = false;
        for (const button of root.querySelectorAll('[data-otp-account]')) {
          if (button.dataset.otpAccount === String(account.id)) button.disabled = false;
        }
      }
    }

    function showForm(account, trigger) {
      const editing = Boolean(account);
      const username = h('input', { type: 'text', maxlength: 32, value: account?.username || '', disabled: editing, autocomplete: 'off' });
      const displayName = h('input', { type: 'text', maxlength: 50, value: account?.displayName || '' });
      const selected = account?.packageIds || (account ? [account.packageId] : assignable.length ? [assignable[0].packageId] : []);
      const selectedNames = new Map((account?.packages || []).map((p) => [p.packageId, p.name]));
      const options = [...selected.filter((id) => !assignable.some((p) => p.packageId === id))
        .map((id) => ({ packageId: id, name: `${selectedNames.get(id) || id} (비활성)` })), ...assignable];
      const packageBoxes = options.map((p) => h('input', { type: 'checkbox', value: p.packageId, checked: selected.includes(p.packageId) }));
      const pkg = h('div', { class: 'check-list', role: 'group', 'aria-label': '권한 패키지 선택' },
        options.map((p, i) => h('label', {}, packageBoxes[i], ' ' + p.name)));
      const active = h('input', { type: 'checkbox', checked: account ? account.active : true });
      managementDialog(ctx, trigger, { title: editing ? `계정 수정 · ${account.username}` : '계정 추가', controls: [
        h('div', { class: 'grid2' }, field('로그인 ID', username), field('표시명', displayName),
          h('div', { class: 'field' }, h('span', { class: 'field-label', text: '권한 패키지(여러 개 선택)' }), pkg)),
        notice('info', '선택한 패키지에서 허용한 화면과 동작을 합쳐 적용합니다. 조회·저장·내보내기는 각각 허용된 구역 범위에서 사용할 수 있습니다.'),
        !editing ? notice('info', '초기 비밀번호가 자동 설정됩니다. 사용자는 첫 로그인 후 비밀번호를 변경해야 합니다.') : null,
        h('div', { class: 'check-list' }, h('label', {}, active, ' 사용(활성)'))],
        task: async () => {
          const checked = packageBoxes.filter((box) => box.checked).map((box) => box.value);
          if (!checked.length) throw new Error('권한 패키지를 하나 이상 선택해 주세요.');
          const packageIds = [...selected.filter((id) => checked.includes(id)), ...checked.filter((id) => !selected.includes(id))];
          if (editing) {
            await ctx.api.patch(`/api/admin/accounts/${encodeURIComponent(account.id)}`,
              { displayName: displayName.value, active: active.checked, packageIds });
          } else {
            const loginId = username.value.trim();
            await ctx.api.post('/api/admin/accounts', {
              username: loginId, displayName: displayName.value,
              packageIds, active: active.checked,
            });
          }
        }, success: '계정을 저장했습니다.', done: afterSave,
      });
    }

    function showReset(account, trigger) {
      managementDialog(ctx, trigger, { title: `비밀번호 초기화 · ${account.username}`, submitLabel: '초기화',
        controls: [notice('warn', '초기화하면 이 계정의 로그인 세션이 모두 종료됩니다.'),
          notice('info', '지정된 초기 비밀번호로 재설정됩니다. 사용자는 로그인 후 비밀번호를 변경하고 다시 로그인해야 합니다.')],
        task: async () => {
          await ctx.api.put(`/api/admin/accounts/${encodeURIComponent(account.id)}/password`, {});
        }, success: '비밀번호를 초기화했습니다.', done: afterSave,
      });
    }
  }
  await render();
}

function showOtpKey(root, username, secret, trigger) {
  const key = h('code', { class: 'otp-registration-key', text: secret, 'aria-label': 'OTP 등록 키' });
  const dialog = h('dialog', { class: 'otp-key-dialog panel', 'aria-labelledby': 'otp-key-title' },
    h('h3', { id: 'otp-key-title', text: 'OTP 등록 키' }),
    h('p', { text: `${username} 계정의 사용자에게 안전한 경로로 전달해 주세요.` }),
    key,
    h('ol', {},
      h('li', { text: '인증 앱에서 계정을 추가하고 설정 키를 직접 입력합니다.' }),
      h('li', { text: '시간 기반으로 설정하고 30초마다 바뀌는 6자리 코드를 확인합니다.' }),
      h('li', { text: 'SMOA에 로그인하면 등록이 완료됩니다.' })),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'button', text: '닫기', onclick: () => dialog.close() })));
  const removeKey = () => {
    key.textContent = '';
    dialog.remove();
    window.removeEventListener('pagehide', removeKey);
    window.removeEventListener('smoa:navigation', removeKey);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  dialog.addEventListener('close', removeKey, { once: true });
  window.addEventListener('pagehide', removeKey, { once: true });
  window.addEventListener('smoa:navigation', removeKey, { once: true });
  root.append(dialog);
  dialog.showModal();
}
