import { clear, field, h } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { calendarPeriod } from './report-view.js';

function action(label, click, glyph, compact = false) {
  return h('button', { type: 'button', class: 'notion-action', 'aria-label': label, title: label, onclick: click },
    glyph && icon(glyph), !compact && label);
}

// A native dialog keeps the popover above sticky table headers and makes Escape
// and keyboard focus work identically on desktop and on a touch screen.
function popup(root, trigger, title, content) {
  const dialog = h('dialog', { class: 'notion-popup', 'aria-label': title });
  const close = () => dialog.close();
  const body = content(close);
  dialog.append(h('div', { class: 'notion-popup-head' }, h('strong', { text: title }), action('닫기', close, 'close', true)), body);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
  });
  const position = () => {
    const anchor = trigger.getBoundingClientRect();
    const box = dialog.getBoundingClientRect();
    dialog.style.left = Math.max(8, Math.min(anchor.left, innerWidth - box.width - 8)) + 'px';
    dialog.style.top = Math.max(8, Math.min(anchor.bottom + 4, innerHeight - box.height - 8)) + 'px';
  };
  const observer = new ResizeObserver(position);
  dialog.addEventListener('close', () => {
    window.removeEventListener('resize', position);
    observer.disconnect();
    dialog.remove();
  }, { once: true });
  root.append(dialog);
  dialog.showModal();
  position();
  observer.observe(dialog);
  window.addEventListener('resize', position);
  body.querySelector('input[type="search"], input[type="text"], select')?.focus({ preventScroll: true });
}

function picker(root, trigger, title, options) {
  popup(root, trigger, title, close => {
    const items = options.map(([label, glyph, pick, active]) => {
      const item = action(label, () => { close(); pick(trigger); }, glyph);
      if (active) item.append(icon('check'));
      return item;
    });
    const search = h('input', { type: 'search', autocomplete: 'off', placeholder: title + ' 검색', 'aria-label': title + ' 검색' });
    const empty = h('small', { class: 'muted', hidden: true, text: '검색 결과가 없습니다.' });
    search.addEventListener('input', () => {
      const query = search.value.trim().toLocaleLowerCase();
      for (const item of items) item.hidden = !item.textContent.toLocaleLowerCase().includes(query);
      empty.hidden = items.some(item => !item.hidden);
    });
    search.addEventListener('keydown', event => {
      if (event.isComposing) return;
      const first = items.find(item => !item.hidden);
      if (event.key === 'Enter') first?.click();
      if (event.key === 'ArrowDown') first?.focus();
    });
    return h('div', { class: 'notion-choices' }, search, h('div', { class: 'notion-options' }, items, empty));
  });
}

const quickKeys = ['foundDate', 'callResult', 'district', 'introducerName'];
const filterKeys = {
  foundDate: ['찾기일', 'foundFrom', 'foundTo'],
  introducerName: ['인도자', 'introducerName'],
  targetName: ['대상자', 'targetName'],
  callResultText: ['콜링 결과 포함', 'callResult'],
  assigned: ['콜링 담당 지정 여부', 'assigned'],
  manpik: ['만픽 확정 여부', 'manpik'],
  round: ['회차별 담당', 'roundCode', 'roundState'],
  member: ['콜링자', 'callerEmployeeId'],
  phoneLast4: ['연락처 끝 4자리', 'phoneLast4'],
  createdFrom: ['등록일 시작', 'createdFrom'],
  trash: ['휴지통만 조회', 'trash'],
  sort: ['정렬', 'sort', 'dir'],
};
const glyphOf = key => key === 'foundDate' || key === 'createdFrom' ? 'clock'
  : key === 'member' || key.startsWith('round-') ? 'people' : 'filter';
const selectedText = control => control.selectedOptions?.[0]?.textContent || control.value.trim();

export function createNotionToolbar({ root, controls, columns, headerFilters, apply, resetFilters, getMember,
    chooseMember, clearMember, views, getView, activate, today, calendar, canDelete }) {
  const labels = new Map(columns.map(column => [column.key, column.label]));
  let timer, settingsBody;
  const { q } = controls;
  const openSearch = value => {
    searchBar.hidden = !value;
    searchButton.setAttribute('aria-expanded', String(value));
    if (value) q.focus();
    else {
      searchButton.focus();
      if (q.value) { q.value = ''; apply(); }
    }
  };
  const searchButton = action('검색', () => openSearch(searchBar.hidden), 'search', true);
  searchButton.setAttribute('aria-expanded', 'false');
  const searchBar = h('div', { class: 'notion-search', role: 'search', hidden: true }, icon('search'), q,
    action('검색 닫기', () => openSearch(false), 'close', true));
  q.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); apply(); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); openSearch(false); }
  });
  function schedule(event) {
    clearTimeout(timer);
    if (!event.isComposing) timer = setTimeout(() => { if (root.isConnected) apply(); }, 280);
  }
  q.addEventListener('input', schedule);
  q.addEventListener('compositionend', schedule);

  function clearFilter(key) {
    if (key === 'member') clearMember();
    for (const name of filterKeys[key].slice(1)) {
      const control = controls[name];
      if (control.type === 'checkbox') control.checked = false;
      else control.value = { sort: 'foundDate', dir: 'desc', roundState: 'has' }[name] || '';
    }
    apply();
  }
  function editFilter(key, trigger) {
    if (key === 'member') return chooseMember(trigger);
    if (key === 'trash') { controls.trash.checked = !controls.trash.checked; apply(); return; }
    const [label, ...names] = filterKeys[key];
    popup(root, trigger, label, close => {
      // Work on temporary controls until Apply. Closing a popup cannot mutate
      // the active query that pagination, download and other filters share.
      const drafts = names.map(name => {
        const original = controls[name];
        const copy = original.cloneNode(true);
        copy.value = original.value;
        copy.removeAttribute('aria-labelledby');
        return copy;
      });
      const commit = () => {
        names.forEach((name, i) => { controls[name].value = drafts[i].value; });
        close();
        apply();
      };
      const labels = { foundFrom: '시작일', foundTo: '종료일', roundCode: '회차', roundState: '담당 여부',
        sort: '정렬 기준', dir: '정렬 방향', targetName: '다음 포함', introducerName: '다음 포함' };
      const warning = h('small', { role: 'alert', class: 'notion-warning', hidden: true });
      const form = h('form', { class: 'notion-filter-form', onsubmit: event => {
        event.preventDefault();
        if (key === 'foundDate' && drafts[1].value && drafts[0].value > drafts[1].value) {
          warning.hidden = false;
          warning.textContent = '종료일은 시작일과 같거나 이후여야 합니다.';
          return;
        }
        commit();
      } }, names.map((name, i) => field(labels[name] || label, drafts[i])), warning);
      if (key === 'foundDate') {
        form.append(h('div', { class: 'notion-periods' }, [['yesterday','어제'], ['today','오늘'], ['week','금주'], ['all','전체 기간']]
          .map(([kind, text]) => action(text, () => {
            [drafts[0].value, drafts[1].value] = calendarPeriod(kind, calendar.weekStart, today);
            commit();
          }))));
      }
      form.append(h('div', { class: 'notion-filter-footer' },
        action(key === 'sort' ? '기본 정렬' : '필터 삭제', () => { close(); clearFilter(key); }),
        h('button', { type: 'submit', class: 'btn small primary', text: '적용' })));
      return form;
    });
  }
  function displayFilter(key) {
    if (key === 'member') return getMember()?.name;
    if (key === 'trash') return controls.trash.checked ? '사용' : '';
    if (key === 'foundDate') {
      const from = controls.foundFrom.value, to = controls.foundTo.value;
      return from === to ? from : (from || '') + ' ~ ' + (to || '');
    }
    const names = filterKeys[key].slice(1);
    if (!controls[names[0]].value) return '';
    return names.map(name => selectedText(controls[name])).join(' · ');
  }
  function displayColumn(key, condition) {
    if (!condition) return '';
    const { values, exclude } = condition;
    if (getView().key === 'unassigned' && key === 'district' && !values.length && !exclude) return '미지정';
    if (values.length === 1 && !values[0]) return exclude ? '비어 있지 않음' : '비어 있음';
    return (values.map(value => headerFilters.labelValue(key, value)).join(', ') || '선택 없음') + (exclude ? ' 제외' : '');
  }
  const columnOptions = columns.filter(({ key }) => headerFilters.supports(key));
  function addFilter(trigger) {
    const snapshot = headerFilters.snapshot();
    const options = Object.entries(filterKeys)
      .filter(([key]) => key !== 'sort' && (key !== 'trash' || canDelete))
      .map(([key, [label]]) => [label, glyphOf(key), button => editFilter(key, button), displayFilter(key)]);
    for (const { key, label } of columnOptions) options.push([
      label + (filterKeys[key] ? ' 값 선택' : ''), glyphOf(key), button => headerFilters.open(key, label, button), snapshot[key],
    ]);
    picker(root, trigger, '필터 추가', options);
  }
  const viewMenu = action('보기 목록', event => picker(root, event.currentTarget, '보기', views.map(view =>
    [view.label, 'databaseTable', () => activate(view), view === getView()])), 'down', true);
  const filterButton = action('필터', event => addFilter(event.currentTarget), 'filterLines', true);
  const sortButton = action('정렬', event => editFilter('sort', event.currentTarget), 'sortArrows', true);
  sortButton.classList.add('notion-sort');
  const settings = action('보기 설정', event => {
    if (settingsBody) popup(root, event.currentTarget, '보기 설정', () => settingsBody);
  }, 'sliders', true);
  settings.disabled = true;
  const tools = h('div', { class: 'notion-tools', role: 'group', 'aria-label': '데이터베이스 도구' },
    viewMenu, filterButton, sortButton, searchButton, settings);
  const chips = h('div', { class: 'notion-chips', role: 'group', 'aria-label': '조회 조건' });
  const count = h('span', { class: 'notion-count', role: 'status' });
  const bar = h('div', { class: 'notion-filter-bar' }, searchBar, chips, count);
  function chip(key, label, value, edit, remove, glyph = glyphOf(key)) {
    const caption = value ? label + ' · ' + value : label;
    const button = action(caption, event => edit(event.currentTarget), glyph);
    if (key === 'sort') {
      button.title = displayFilter('sort') + ' 정렬';
      button.setAttribute('aria-label', button.title);
    }
    button.lastChild.replaceWith(h('span', { text: caption }));
    button.append(icon('down'));
    return h('span', { class: 'notion-chip', 'data-active': String(!!value) }, button,
      value && remove && action(label + ' 필터 삭제', remove, 'close', true));
  }
  function refresh() {
    clearTimeout(timer);
    const view = getView();
    const columns = headerFilters.snapshot();
    const custom = Object.keys(filterKeys).filter(key => key !== 'sort' && displayFilter(key));
    const changed = custom.length || q.value || controls.sort.value !== 'foundDate' || controls.dir.value !== 'desc'
      || JSON.stringify(columns) !== JSON.stringify(view.columns || {});
    filterButton.setAttribute('aria-pressed', String(!!(custom.length || Object.keys(columns).length)));
    sortButton.title = '정렬 · ' + displayFilter('sort');
    if (q.value) { searchBar.hidden = false; searchButton.setAttribute('aria-expanded', 'true'); }
    clear(chips);
    chips.append(chip('sort', selectedText(controls.sort), '', t => editFilter('sort', t),
      null, controls.dir.value === 'desc' ? 'down' : 'up'));
    const keys = new Set([...(view.key === 'all' ? quickKeys : view.key === 'unassigned' || view.key.startsWith('recall-') ? [] : ['foundDate']), ...custom, ...Object.keys(columns)]);
    for (const key of keys) {
      if (filterKeys[key] && (custom.includes(key) || !columns[key])) {
        chips.append(chip(key, filterKeys[key][0], displayFilter(key), t => editFilter(key, t), () => clearFilter(key)));
      }
      if (columns[key] || !filterKeys[key]) {
        const label = labels.get(key) || key;
        chips.append(chip(key, label, displayColumn(key, columns[key]), t => headerFilters.open(key, label, t),
          () => headerFilters.remove(key)));
      }
    }
    chips.append(action('필터 추가', event => addFilter(event.currentTarget), 'plus'));
    if (changed) chips.append(action('초기화', resetFilters));
    count.textContent = '';
    settings.disabled = true;
  }
  function showList(total, ...elements) {
    count.textContent = total.toLocaleString('ko-KR') + '건';
    settings.disabled = false;
    const panel = h('div', { class: 'notion-settings' }, elements);
    settingsBody = panel;
    const close = () => panel.closest('dialog')?.close();
    panel.addEventListener('change', close);
    panel.addEventListener('click', event => { if (event.target.closest('button')) close(); });
  }
  return { tools, bar, refresh, showList };
}
