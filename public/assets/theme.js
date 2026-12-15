/**
 * 화면 모드: 라이트/다크, 색상 테마, 밀도. 기존 SMOA 데스크톱 앱과 같은 저장 키에 웹 팔레트를 저장한다.
 * <head>에서 일반 스크립트로 먼저 읽혀 첫 화면부터 저장된 모드가 적용된다(깜빡임 없음).
 * 저장소를 쓸 수 없거나 값이 올바르지 않으면 기본값(청량한 블루 / 표준 보기)으로 동작한다.
 * 라이트/다크를 직접 고른 적이 없으면 기기 설정(prefers-color-scheme)을 따르고, 고르면 그 값을 저장해 유지한다.
 * 조절 장치는 [data-display-controls] 자리에 한 곳에서 만들어 로그인·업무·관리 화면이 똑같이 쓴다.
 */
(() => {
  const PREFERENCES = {
    design: {
      label: '색상 테마', name: '화면 색상 테마', key: 'smoa-design-v2', fallback: 'navy',
      choices: [['navy', '청량한 블루'], ['sage', '차분한 그린'], ['sand', '따뜻한 샌드'], ['slate', '슬레이트 인디고'], ['black', '블랙']],
    },
    density: {
      label: '밀도', name: '화면 밀도', key: 'smoa-density', fallback: 'balanced',
      choices: [['balanced', '표준 보기'], ['spacious', '여유 보기'], ['compact', '촘촘 보기']],
    },
  };
  const THEME_KEY = 'smoa-theme';
  const root = document.documentElement;

  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* 저장소를 못 쓰면 이번 방문에만 적용 */ } };

  function setPreference(name, value, save) {
    const { choices, fallback, key } = PREFERENCES[name];
    const mode = choices.some(([v]) => v === value) ? value : fallback;
    root.dataset[name] = mode;
    for (const select of document.querySelectorAll(`select[data-display-preference="${name}"]`)) select.value = mode;
    if (save) write(key, mode);
    if (name === 'design' && root.dataset.theme) syncThemeColor(root.dataset.theme);
  }

  const systemDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const savedTheme = () => { const v = read(THEME_KEY); return v === 'dark' || v === 'light' ? v : null; };
  const preferredTheme = () => savedTheme() || (systemDark?.matches ? 'dark' : 'light');

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    // 지금 누르면 바뀔 모드를 보여준다: 다크 화면에서는 해, 라이트 화면에서는 달.
    sun: ['M12 3v2', 'M12 19v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M3 12h2', 'M19 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
    moon: ['M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  };
  function themeIcon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'theme-icon' })) svg.setAttribute(k, v);
    if (name === 'sun') {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '4');
      svg.append(c);
    }
    for (const d of ICONS[name]) { const path = document.createElementNS(SVG_NS, 'path'); path.setAttribute('d', d); svg.append(path); }
    return svg;
  }

  function syncThemeColor(mode) {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta && document.head) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
    if (!meta) return;
    const bg = getComputedStyle(root).getPropertyValue('--design-background').trim();
    meta.content = bg || (mode === 'dark' ? '#0a1120' : '#f2f5fa');
  }

  let switchFrame = 0, settleFrame = 0;
  function beginThemeSwitch() {
    cancelAnimationFrame(switchFrame);
    cancelAnimationFrame(settleFrame);
    root.classList.add('theme-switching');
    // 새 팔레트가 한 번 그려질 때까지 기존 hover 등의 개별 전환을 막는다.
    // 모드 자체는 즉시 바꾸며, 큰 표를 복제하거나 강제로 재배치하지 않는다.
    switchFrame = requestAnimationFrame(() => {
      switchFrame = 0;
      settleFrame = requestAnimationFrame(() => {
        settleFrame = 0;
        root.classList.remove('theme-switching');
      });
    });
  }
  function setTheme(value, save, liveUpdate) {
    const mode = value === 'dark' ? 'dark' : 'light';
    if (liveUpdate && root.dataset.theme && root.dataset.theme !== mode) beginThemeSwitch();
    root.dataset.theme = mode;
    for (const b of document.querySelectorAll('[data-action="theme-toggle"]')) {
      const label = document.createElement('span');
      label.className = 'theme-label';
      label.textContent = mode === 'dark' ? '라이트' : '다크';
      b.replaceChildren(themeIcon(mode === 'dark' ? 'sun' : 'moon'), label);
      b.setAttribute('aria-label', mode === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
      b.title = mode === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환';
    }
    if (save) write(THEME_KEY, mode);
    syncThemeColor(mode);
  }

  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...kids);
    return node;
  };

  function renderControls() {
    for (const box of document.querySelectorAll('[data-display-controls]')) {
      if (box.childElementCount) continue;
      for (const [name, p] of Object.entries(PREFERENCES)) {
        const id = `${box.dataset.displayControls || 'display'}-${name}`;
        const select = el('select', { id, 'data-display-preference': name, 'aria-label': p.name },
          ...p.choices.map(([v, text]) => el('option', { value: v }, text)));
        box.append(el('label', { class: 'display-preference', for: id }, el('span', {}, p.label), select));
      }
      box.append(el('button', { type: 'button', class: 'secondary small', 'data-action': 'theme-toggle' }));
    }
    for (const name of Object.keys(PREFERENCES)) setPreference(name, root.dataset[name], false);
    setTheme(root.dataset.theme, false, false);
  }

  // 먼저 저장된 값을 적용한다. 저장은 사용자가 바꿀 때만 한다.
  for (const [name, p] of Object.entries(PREFERENCES)) setPreference(name, read(p.key), false);
  setTheme(preferredTheme(), false, false);

  document.addEventListener('DOMContentLoaded', renderControls);
  document.addEventListener('smoa:display-controls-ready', renderControls);
  document.addEventListener('change', (e) => {
    const name = e.target?.dataset?.displayPreference;
    if (name && Object.hasOwn(PREFERENCES, name)) setPreference(name, e.target.value, true);
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-action="theme-toggle"]')) setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true, true);
  });
  // 직접 고른 적이 없으면 기기의 라이트/다크 변경을 따라간다.
  systemDark?.addEventListener?.('change', () => { if (!savedTheme()) setTheme(preferredTheme(), false, true); });
  // 다른 탭에서 바꾼 모드도 바로 따라간다.
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) setTheme(e.newValue || preferredTheme(), false, true);
    for (const [name, p] of Object.entries(PREFERENCES)) if (e.key === p.key) setPreference(name, e.newValue, false);
  });
})();
