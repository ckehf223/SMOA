// 공통 셸: 로그인 확인 → 서버 권한 메뉴 → 프로그램 페이지(HTML 조각, 서버가 권한 검사) → 모듈 스크립트 로딩.
// 메뉴 표시는 편의일 뿐이며 페이지(/pages/*)와 API 는 서버가 다시 검사한다.
import { api, logout, me as fetchMe } from './api.js';
import { openSamdongAccount } from './samdong-account.js';
import { menuPath, menuTree } from './menu-layout.js';
import { MODULES } from './modules.js';
import { installProgramFinder } from './program-finder.js';
import { installDatePickers } from './date-picker.js';
import { installTableViewports } from './table-viewport.js';
import { clear, errorMessage, h, notice, toast } from './ui.js';
import { icon, programIcon } from './icons.js';
import { homeProgramId, legacyRoute } from './app-route.js';
import { createViewStateStore } from './view-state.js';
import { preserveScrollPosition } from './scroll-position.js';
import { programContext } from './program-context.js';
import { programSession } from './program-session.js';
import { createWorkspaceTabs, renderWorkspaceTabs } from './workspace-tabs.js';
import { capturePosition, restorePosition } from './workspace-position.js';

const navEl = document.getElementById('nav');
const mainEl = document.getElementById('main');
const tabBar = document.getElementById('workspace-tabs');
const sidebar = document.getElementById('sidebar');
const sidebarFrame = document.getElementById('sidebar-frame');
const navRail = document.getElementById('nav-rail');
const navCollapse = document.getElementById('nav-collapse');
const navToggle = document.getElementById('nav-toggle');
const navClose = document.getElementById('nav-close');
const backdrop = document.getElementById('nav-backdrop');
const workarea = document.getElementById('workarea');
const mobileDisplay = document.getElementById('mobile-display');
const sidebarAccount = document.getElementById('sidebar-account');
const displayControls = document.getElementById('display-controls');
const topbar = displayControls.parentElement;
const compact = window.matchMedia('(max-width: 760px)');
const sidebarPreference = 'smoa-sidebar-collapsed';
let desktopCollapsed = false;
try { desktopCollapsed = localStorage.getItem(sidebarPreference) === 'true'; } catch {}
let peekOpen = false;
let peekCloseTimer;
let suppressFocusPeek = false;
let navigationScrollTop = 0;
const initialRoute = legacyRoute(location.hash);
history.replaceState(history.state, '', '/');
history.scrollRestoration = 'manual';
let current = null; // 로그인한 me 응답
window.addEventListener('smoa:password-change-required', () => window.location.replace('/password.html'));
let pageRequest;
let session;
let tabs;
let mounted;
let routeState;
let leaveGuard;
let discardOnLeave;
// Completed pages are detached, never hidden together in the live document.
// The map belongs to this login and is never serialized to browser storage.
const suspended = new Map();
function forgetPage(id) {
  const page = suspended.get(id);
  if (!page) return;
  suspended.delete(id);
  page.request.abort();
  page.viewState.dispose();
}
function forgetPages() {
  for (const id of suspended.keys()) forgetPage(id);
}
function parkPage() {
  const id = activeViewState?.programId;
  const section = mounted?.closest('.program-page');
  if (section?.isConnected && tabs?.find(id) && !session.reading && !session.saving &&
      !discardOnLeave?.() && !section.querySelector('dialog[open]') &&
      ![...section.querySelectorAll('input[type=password],input[type=file]')].some(input => input.value)) {
    captureView();
    activeViewState.suspend();
    session.suspend();
    section.dataset.workspaceSuspended = '';
    suspended.set(id, { section, mounted, session, request:pageRequest, viewState:activeViewState,
      leaveGuard, discardOnLeave });
    section.remove();
    mounted = activeViewState = null;
  } else {
    releaseViewState();
    pageRequest?.abort();
  }
  pageRequest = session = leaveGuard = discardOnLeave = undefined;
}
let leaveSequence=0;

// Only pages with pending edits register a guard. Ignore an older, slower
// navigation if a second menu was chosen while the writes were in flight.
async function canLeavePage({ loggingOut = false } = {}) {
  const sequence=++leaveSequence;
  const ok=await leaveGuard?.();
  if (sequence !== leaveSequence || !current || !tabs) return false;
  if (session?.saving) {
    toast('저장 중입니다. 완료 후 이동해 주세요.', 'warn');
    return false;
  }
  return ok !== false || (loggingOut && window.confirm('아직 저장되지 않은 입력을 버리고 로그아웃할까요?'));
}
let viewStateStore;
let activeViewState;
function captureView() {
  if (mounted?.isConnected && activeViewState) activeViewState.set('workspace.position', capturePosition(mounted));
}
function releaseViewState() {
  captureView();
  mounted = null;
  activeViewState?.dispose();
  activeViewState = null;
}
function clearViewState() {
  releaseViewState();
  pageRequest?.abort();
  forgetPages();
  tabs?.clear();
  tabs = viewStateStore = null;
  tabBar.hidden = true;
  tabBar.replaceChildren();
}
function makeViewStateStore() {
  let storage;
  try { storage = sessionStorage; } catch {}
  const store = createViewStateStore(current.accountId, storage);
  tabs = createWorkspaceTabs(store, current.menus || []);
  return store;
}

function renderTabs() {
  renderWorkspaceTabs(tabBar, tabs.ids(), current.menus, routeState?.programId,
    homeProgramId(current.menus), navigate, closeTab);
}

async function closeTab(id) {
  if (!current || !tabs || (id && !tabs.find(id))) return;
  if (id && id !== routeState?.programId) {
    forgetPage(id);
    tabs.close(id);
    renderTabs();
    return;
  }
  if (!await canLeavePage()) return;
  releaseViewState();
  if (!id) forgetPages();
  const next = id ? tabs.close(id) : tabs.clear();
  switchProgram(next || homeProgramId(current.menus), '', true);
}

document.getElementById('program-find').prepend(icon('search'));
document.getElementById('logout').prepend(icon('logout'));
const samdongAccount = document.getElementById('samdong-account');
samdongAccount?.prepend(icon('send'));
samdongAccount?.addEventListener('click', () => {
  closeTransientNavigation();
  openSamdongAccount(api);
});

const finder = installProgramFinder({
  navigate(id) {
    navigate(id);
  },
  closeNavigation() {
    closeTransientNavigation();
  },
});

window.addEventListener('smoa:unauthorized', () => {
  // 세션 만료: 다시 로그인하도록 안내한다. 진행 중이던 변경 요청은 자동 재시도하지 않는다.
  clearViewState();
  window.location.replace('/');
});

document.getElementById('logout').addEventListener('click', async () => {
  if (!await canLeavePage({ loggingOut:true })) return;
  pageRequest?.abort();
  clearViewState();
  await logout().catch(() => {});
  current = null;
  window.location.replace('/');
});

function syncMenuControls() {
  const mobile = compact.matches;
  const expanded = mobile ? sidebar.classList.contains('open') : !desktopCollapsed || peekOpen;
  const wasHidden = sidebar.hidden;
  if (!mobile && !wasHidden && !expanded) navigationScrollTop = navEl.scrollTop;
  const label = mobile && expanded ? '메뉴 닫기' : '메뉴 열기';
  navToggle.replaceChildren(icon('grid'), ...(mobile ? [h('span', { text: '메뉴' })] : []));
  navToggle.setAttribute('aria-expanded', String(expanded));
  navToggle.setAttribute('aria-label', label);
  navToggle.title = label;
  const collapseLabel = desktopCollapsed ? '메뉴 고정하기' : '메뉴 접기';
  navCollapse.replaceChildren(icon(desktopCollapsed ? 'chevron' : 'back'));
  navCollapse.setAttribute('aria-label', collapseLabel);
  navCollapse.title = collapseLabel;
  sidebarFrame.classList.toggle('is-collapsed', !mobile && desktopCollapsed);
  sidebarFrame.classList.toggle('is-peeking', !mobile && desktopCollapsed && peekOpen);
  navRail.hidden = mobile || !desktopCollapsed;
  sidebar.hidden = !mobile && !expanded;
  sidebar.inert = !expanded;
  if (!mobile && wasHidden && expanded) navEl.scrollTop = navigationScrollTop;
}

function focusNavigation(control) {
  suppressFocusPeek = true;
  control.focus({ preventScroll: true });
  suppressFocusPeek = false;
}

function setPeek(open) {
  clearTimeout(peekCloseTimer);
  peekOpen = Boolean(open && !compact.matches && desktopCollapsed);
  if (!compact.matches && !peekOpen && desktopCollapsed && sidebar.contains(document.activeElement)) focusNavigation(navToggle);
  syncMenuControls();
}

function schedulePeekClose() {
  clearTimeout(peekCloseTimer);
  if (!peekOpen) return;
  peekCloseTimer = setTimeout(() => {
    const focused = document.activeElement;
    if (sidebarFrame.matches(':hover') || sidebarFrame.contains(focused) && focused.matches(':focus-visible')) return;
    setPeek(false);
  }, 180);
}

function closeTransientNavigation() {
  if (sidebar.classList.contains('open')) setMenu(false);
  if (peekOpen) setPeek(false);
}

function setDesktopCollapsed(collapsed) {
  desktopCollapsed = collapsed;
  peekOpen = false;
  clearTimeout(peekCloseTimer);
  try { localStorage.setItem(sidebarPreference, String(collapsed)); } catch {}
  setMenu(false);
  focusNavigation(collapsed ? navToggle : navCollapse);
}

function setMenu(open) {
  open = compact.matches && open;
  sidebar.classList.toggle('open', open);
  backdrop.hidden = !open;
  workarea.inert = open;
  if (open) {
    sidebar.setAttribute('role', 'dialog');
    sidebar.setAttribute('aria-modal', 'true');
    sidebar.setAttribute('aria-label', '업무 메뉴');
    navClose.focus({ preventScroll: true });
  } else {
    sidebar.removeAttribute('role');
    sidebar.removeAttribute('aria-modal');
    sidebar.removeAttribute('aria-label');
  }
  syncMenuControls();
}

function closeMenu() {
  setMenu(false);
  if (compact.matches) navToggle.focus({ preventScroll: true });
}

function updateMenuLayout() {
  const focused = document.activeElement;
  const menuHadFocus = sidebar.contains(focused) || displayControls.contains(focused);
  peekOpen = false;
  clearTimeout(peekCloseTimer);
  if (compact.matches) topbar.prepend(navToggle);
  else navRail.append(navToggle);
  setMenu(false);
  mobileDisplay.hidden = !compact.matches;
  sidebarAccount.open = !compact.matches;
  mobileDisplay.open = false;
  (compact.matches ? mobileDisplay : topbar).append(displayControls);
  if (compact.matches && menuHadFocus) navToggle.focus({ preventScroll: true });
  if (!compact.matches) {
    if (focused === navToggle || focused === navClose || (desktopCollapsed && sidebar.contains(focused))) {
      focusNavigation(desktopCollapsed ? navToggle : navCollapse);
    } else if (displayControls.contains(focused)) {
      focused.focus({ preventScroll: true });
    }
  }
}

navToggle.addEventListener('click', () => {
  if (compact.matches) setMenu(!sidebar.classList.contains('open'));
  else setDesktopCollapsed(false);
});
navCollapse.addEventListener('click', () => { if (!compact.matches) setDesktopCollapsed(!desktopCollapsed); });
sidebarFrame.addEventListener('pointerenter', (event) => {
  if (!compact.matches && desktopCollapsed && event.pointerType !== 'touch') setPeek(true);
});
sidebarFrame.addEventListener('pointerleave', schedulePeekClose);
sidebarFrame.addEventListener('focusin', (event) => {
  if (!suppressFocusPeek && event.target.matches(':focus-visible') && !compact.matches && desktopCollapsed) setPeek(true);
});
sidebarFrame.addEventListener('focusout', (event) => { if (!sidebarFrame.contains(event.relatedTarget)) schedulePeekClose(); });
navClose.addEventListener('click', closeMenu);
backdrop.addEventListener('click', closeMenu);
compact.addEventListener('change', updateMenuLayout);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && peekOpen) {
    event.preventDefault();
    setPeek(false);
    return;
  }
  if (!sidebar.classList.contains('open')) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMenu();
  } else if (event.key === 'Tab') {
    const focusable = [...sidebar.querySelectorAll('a[href], button, select, summary')]
      .filter((control) => !control.disabled && control.getClientRects().length
        && !control.closest('details:not([open]) > :not(summary)'));
    const target = event.shiftKey ? focusable.at(-1) : focusable[0];
    const boundary = event.shiftKey ? focusable[0] : focusable.at(-1);
    if (document.activeElement === boundary) {
      event.preventDefault();
      target?.focus();
    }
  }
});
updateMenuLayout();

function renderNav() {
  let open;
  if (navEl.childElementCount) {
    open = new Set([...navEl.querySelectorAll('details[open]')].map((section) => section.dataset.menuPath));
  } else {
    try { open = new Set(JSON.parse(localStorage.getItem('smoa:open-menus:' + current.accountId) || '[]')); }
    catch { open = new Set(); }
  }
  const scrollBox = navEl;
  const previousScroll = scrollBox.scrollTop;
  const focusedId = navEl.contains(document.activeElement) ? document.activeElement.dataset.programId : null;
  clear(navEl);
  function renderItems(nodes, depth = 0) {
    return nodes.flatMap((node) => {
      if (node.programId) {
        return h('li', {}, h('a', {
          class: depth ? 'nav-link' : 'nav-link nav-link-root',
          href: '/', 'data-program-id': node.programId,
          onclick: (event) => { event.preventDefault(); navigate(node.programId); },
        }, programIcon(node.programId), h('span', { text: node.name })));
      }
      const children = renderItems(node.children, depth + 1);
      if (!children.length) return [];
      return h('li', {}, h('details', {
        class: depth ? 'nav-group nav-subgroup' : 'nav-group',
        'data-menu-path': node.path, open: open.has(node.path),
      }, h('summary', {}, h('span', { class: 'nav-chevron', 'aria-hidden': 'true' }, icon('chevron')), node.name),
      h('ul', { class: 'nav-children' }, children)));
    });
  }
  const tree = h('ul', { class: 'nav-tree' }, renderItems(menuTree(current.menus, current.menuGroups)));
  navEl.append(tree);
  if (focusedId) [...navEl.querySelectorAll('.nav-link')].find((link) => link.dataset.programId === focusedId)?.focus({ preventScroll: true });
  scrollBox.scrollTop = previousScroll;
  finder.setMenus(current.menus, current.accountId);
}

navEl.addEventListener('toggle', (event) => {
  if (!current || !event.target.matches('details[data-menu-path]')) return;
  const open = [...navEl.querySelectorAll('details[open]')].map((section) => section.dataset.menuPath);
  try { localStorage.setItem('smoa:open-menus:' + current.accountId, JSON.stringify(open)); } catch {}
}, true);

function markActive(programId) {
  for (const link of navEl.querySelectorAll('.nav-link')) {
    if (link.dataset.programId === programId) {
      link.setAttribute('aria-current', 'page');
      for (let section = link.closest('details'); section; section = section.parentElement.closest('details')) {
        section.open = true;
      }
    } else link.removeAttribute('aria-current');
  }
}

function markLocation(item) {
  const path = menuPath(item.group);
  const group = document.getElementById('crumb-group');
  group.textContent = path.join(' / ') || 'WORKSPACE';
  group.hidden = false;
  document.getElementById('crumb-separator').hidden = false;
  document.getElementById('crumb').textContent = item.name;
  document.title = item.name + ' · SMOA';
}

function accessChanged(previous, next) {
  const access = me => [me.accountId, me.packageActive, me.pkg, me.permissions, me.dataScope, me.actionScopes, me.menus];
  return JSON.stringify(access(previous)) !== JSON.stringify(access(next));
}

async function refreshMenus(isCurrent, verified) {
  const previous = current;
  const next = verified || await fetchMe();
  if (!isCurrent()) return;
  if (next.passwordChangeRequired) { window.location.replace('/password.html'); return; }
  const changed = accessChanged(previous, next);
  if (changed) forgetPages();
  if (previous.accountId !== next.accountId) clearViewState();
  current = next;
  if (!viewStateStore) viewStateStore = makeViewStateStore();
  tabs.restrict(current.menus);
  renderNav();
  if (previous.accountId !== next.accountId) {
    route(null);
    return;
  }
  renderTabs();
  if (changed && previous.accountId === next.accountId && current.menus.some(menu => menu.programId === routeState?.programId)) {
    if(!await canLeavePage())return;
    await preserveScrollPosition(mainEl, () => openProgram(routeState.programId, true));
    return;
  }
  if (changed) { route(routeState); return; }
  const item = current.menus.find((menu) => menu.programId === routeState?.programId);
  if (item) {
    markActive(item.programId);
    markLocation(item);
  } else {
    route(routeState);
  }
}

function showMessage(kind, message) {
  clear(mainEl).append(notice(kind, message));
}

function showRetry(container, message, retry) {
  const retryButton = h('button', { type: 'button', class: 'btn small', text: '다시 시도', onclick: retry });
  clear(container).append(h('section', { class: 'panel program-load-feedback' }, notice('error', message), retryButton));
}

/** 서버가 허용한 프로그램만 이 함수에 도달한다. 페이지 조각 요청도 서버가 다시 검사한다. */
async function openProgram(programId, retry = false) {
  leaveGuard=discardOnLeave=undefined;
  releaseViewState();
  pageRequest?.abort();
  const request = new AbortController();
  pageRequest = request;
  session = programSession(api, request.signal);
  const isCurrent = () => pageRequest === request && !request.signal.aborted;
  const tryAgain = () => isCurrent() && openProgram(programId, true);
  const initialQuery = new URLSearchParams(routeState?.query || '');
  const context = programContext(current,programId);
  const item = context?.program;
  if (!item) {
    showMessage('error', '이 프로그램을 열 권한이 없거나 사용할 수 없습니다.');
    return;
  }
  markActive(programId);
  markLocation(item);
  closeTransientNavigation();
  if (!retry) window.scrollTo({ top:0, left:0, behavior:'instant' });
  mainEl.focus({ preventScroll: true });
  mainEl.setAttribute('aria-busy', 'true');
  const saved = suspended.get(programId);
  if (saved && !retry && !initialQuery.size) {
    try {
      // Recheck account and scope before revealing previously authorized results.
      const next = await api.get('/api/auth/me', { signal: request.signal });
      if (!isCurrent() || saved !== suspended.get(programId)) return;
      if (next.passwordChangeRequired || accessChanged(current, next)) {
        await refreshMenus(isCurrent, next);
        return;
      }
      suspended.delete(programId);
      pageRequest = saved.request;
      request.abort();
      session = saved.session;
      session.resume();
      activeViewState = saved.viewState;
      activeViewState.resume();
      leaveGuard = saved.leaveGuard;
      discardOnLeave = saved.discardOnLeave;
      mounted = saved.mounted;
      delete saved.section.dataset.workspaceSuspended;
      mainEl.replaceChildren(saved.section);
      finder.remember(programId);
      await restorePosition(mounted, activeViewState.get('workspace.position'), pageRequest.signal, { existing:true })();
      if (pageRequest === saved.request) mainEl.removeAttribute('aria-busy');
    } catch (error) {
      if (isCurrent()) {
        mainEl.removeAttribute('aria-busy');
        showRetry(mainEl, errorMessage(error), () => isCurrent() && openProgram(programId));
      }
    }
    return;
  }
  forgetPage(programId);
  clear(mainEl).append(h('p', { class: 'muted program-loading', role: 'status', text: item.name + ' 불러오는 중…' }));
  try {
    const response = await fetch(item.page, {
      credentials: 'same-origin', headers: { Accept: 'text/html' }, signal: request.signal,
    });
    if (!isCurrent()) return;
    if (response.status === 401) { window.dispatchEvent(new CustomEvent('smoa:unauthorized')); return; }
    if (response.status === 403) { showMessage('error', '이 화면에 대한 권한이 없습니다.'); return; }
    if (!response.ok) { showRetry(mainEl, '화면을 불러오지 못했습니다.', tryAgain); return; }
    const html = await response.text();
    if (!isCurrent()) return;
    const doc = new DOMParser().parseFromString(html, 'text/html'); // 가져온 화면 조각을 문서에 표시한다
    const title = doc.querySelector('.program-page .page-head .page-title');
    if (title) title.textContent = item.name;
    clear(mainEl);
    for (const node of Array.from(doc.body.childNodes)) mainEl.append(document.importNode(node, true));
    const body = mainEl.querySelector('.program-body');
    const scriptPath = MODULES[item.module];
    if (!body) { showRetry(mainEl, '화면 형식이 올바르지 않습니다.', tryAgain); return; }
    if (!scriptPath) {
      body.append(notice('warn', '이 프로그램의 모듈이 아직 등록되지 않았습니다. 관리자에게 문의해 주세요.'));
      return;
    }
    try {
      const module = await import(scriptPath);
      if (!isCurrent()) return;
      const viewState = viewStateStore.scope(programId, { restore: !initialQuery.toString() });
      activeViewState = viewState;
      const restore = restorePosition(body, viewState.get('workspace.position'), request.signal);
      await module.mount({
        ...context, container: body,
        pageActions: body.closest('.program-page')?.querySelector('[data-page-actions]'),
        initialQuery, viewState, api:session.api, signal:request.signal,
        navigate:(...args) => isCurrent() && navigate(...args),
        toast:(...args) => { if (isCurrent()) toast(...args); },
        refreshMenus:() => isCurrent() && refreshMenus(isCurrent),
        setLeaveGuard:(guard, discard)=>{if(isCurrent()){leaveGuard=guard;discardOnLeave=discard;}},
      });
      if (isCurrent()) await restore();
      if (isCurrent()) {
        mounted = body;
        finder.remember(programId);
      }
    } catch (error) {
      if (isCurrent()) showRetry(body, errorMessage(error), tryAgain);
    }
  } catch (error) {
    if (isCurrent()) showRetry(mainEl, '화면을 불러오지 못했습니다. 네트워크를 확인해 주세요.', tryAgain);
  } finally {
    if (isCurrent()) mainEl.removeAttribute('aria-busy');
  }
}

async function navigate(programId, query = '', replace = false) {
  if (!current) return;
  if (!replace && routeState?.programId === programId && !new URLSearchParams(query).size) {
    ++leaveSequence;
    closeTransientNavigation();
    return;
  }
  if (!await canLeavePage()) return;
  switchProgram(programId, query, replace);
}

function switchProgram(programId, query, replace) {
  if (!current.menus.some(menu => menu.programId === programId)) {
    route({ programId });
    return;
  }
  const next = { programId, query: new URLSearchParams(query).toString() };
  if (!replace && routeState?.programId === next.programId && routeState.query === next.query) {
    closeTransientNavigation();
    mainEl.focus({ preventScroll: true });
    return;
  }
  const tabKey = tabs.open(programId);
  history[replace ? 'replaceState' : 'pushState']({ smoa: { ...next, tabKey, accountId: current.accountId } }, '', '/');
  route(next);
}

function route(requested) {
  if (!current) return;
  parkPage();
  window.dispatchEvent(new Event('smoa:navigation'));
  routeState = requested;
  if (current.noMenu || !current.menus.length) {
    tabBar.hidden = true;
    tabBar.replaceChildren();
    pageRequest?.abort();
    mainEl.removeAttribute('aria-busy');
    showMessage('warn', '사용할 수 있는 프로그램이 없습니다. 관리자에게 권한 패키지 부여를 요청해 주세요.');
    return;
  }
  if (!requested?.programId) {
    navigate(homeProgramId(current.menus), '', true);
    return;
  }
  if (!current.menus.some(menu => menu.programId === requested.programId)) {
    pageRequest?.abort();
    mainEl.removeAttribute('aria-busy');
    markActive(null);
    renderTabs();
    document.getElementById('crumb-group').hidden = true;
    document.getElementById('crumb-separator').hidden = true;
    document.getElementById('crumb').textContent = '접근 제한';
    document.title = 'SMOA';
    showMessage('error', '이 프로그램을 열 권한이 없거나 사용할 수 없습니다.');
    return;
  }
  tabs.open(requested.programId);
  renderTabs();
  openProgram(requested.programId);
}

function historyRoute() {
  const saved = history.state?.smoa;
  if (saved?.accountId !== current.accountId) return null;
  // Older history entries must not reopen closed tabs or replay a one-time deep link.
  if (saved.tabKey && saved.tabKey !== tabs.find(saved.programId)?.key) return null;
  return { programId:saved.programId, query:saved.tabKey ? '' : saved.query };
}

document.getElementById('brand-home').addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (!current) return;
  const home = homeProgramId(current.menus);
  if (home && !current.noMenu) navigate(home);
  else closeTransientNavigation();
});

document.addEventListener('click', event => {
  if (event.defaultPrevented) return;
  const programLink = event.target.closest('a[data-smoa-program]');
  if (!programLink) return;
  event.preventDefault();
  navigate(programLink.dataset.smoaProgram, programLink.dataset.smoaQuery);
});

async function start() {
  try {
    current = await fetchMe();
  } catch (error) {
    window.location.replace('/login.html');
    return;
  }
  if (current.passwordChangeRequired) { window.location.replace('/password.html'); return; }
  document.getElementById('who').textContent = current.displayName;
  viewStateStore = makeViewStateStore();
  document.getElementById('permission-package').textContent = current.pkg?.name || '';
  document.getElementById('dev-badge').hidden = !current.devMemory;
  if (!current.packageActive) {
    showMessage('warn', '권한 패키지가 비활성이거나 없습니다. 관리자에게 문의해 주세요.');
    return;
  }
  renderNav();
  window.addEventListener('popstate', async () => {
    if (location.hash) return;
    const target=historyRoute();
    if (!target || !await canLeavePage()) {
      if(current && routeState)history.replaceState({smoa:{...routeState,tabKey:tabs.find(routeState.programId)?.key,accountId:current.accountId}},'','/');
      return;
    }
    if (target.programId !== routeState?.programId) route(target);
  });
  window.addEventListener('hashchange', () => {
    if (!location.hash) return;
    const target = legacyRoute(location.hash);
    history.replaceState(null, '', '/');
    if (target) navigate(target.programId, target.query, true);
    else route(null);
  });
  if (initialRoute) navigate(initialRoute.programId, initialRoute.query, true);
  else route(historyRoute());
}

installDatePickers();
installTableViewports();
window.addEventListener('pagehide', () => { captureView(); activeViewState?.capture(); });
start();
