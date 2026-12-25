import { useEffect, useState } from 'react';

const preferences = [
  { name: 'design', key: 'smoa-design-v2', label: '색상 테마', title: '화면 색상 테마',
    choices: [['navy', '청량한 블루'], ['sage', '차분한 그린'], ['sand', '따뜻한 샌드'], ['slate', '슬레이트 인디고'], ['black', '블랙']] },
  { name: 'density', key: 'smoa-density', label: '밀도', title: '화면 밀도',
    choices: [['balanced', '표준 보기'], ['spacious', '여유 보기'], ['compact', '촘촘 보기']] },
] as const;
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 이번 방문에만 적용 */ } };
const root = document.documentElement;

export function DisplayControls({ id }: { id: string }) {
  const [, refresh] = useState(0);
  const dark = root.dataset.theme === 'dark';
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => {
      let saved: string | null = null;
      try { saved = localStorage.getItem('smoa-theme'); } catch { /* 기기 설정 사용 */ }
      if (saved !== 'dark' && saved !== 'light') { root.dataset.theme = media.matches ? 'dark' : 'light'; refresh(n => n + 1); }
    };
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, []);
  const toggle = () => {
    root.classList.add('theme-switching');
    root.dataset.theme = dark ? 'light' : 'dark';
    save('smoa-theme', root.dataset.theme);
    refresh(n => n + 1);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  };
  const label = dark ? '라이트 모드로 전환' : '다크 모드로 전환';
  return <>
    {preferences.map(({ name, key, label: text, title, choices }) => <label key={name} className="display-preference" htmlFor={`${id}-${name}`}>
      <span>{text}</span>
      <select id={`${id}-${name}`} data-display-preference={name} aria-label={title} value={root.dataset[name]}
        onChange={event => { root.dataset[name] = event.target.value; save(key, event.target.value); refresh(n => n + 1); }}>
        {choices.map(([value, choice]) => <option key={value} value={value}>{choice}</option>)}
      </select></label>)}
    <button type="button" className="secondary small" data-action="theme-toggle" aria-label={label} title={label} onClick={toggle}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="theme-icon">
        {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
      </svg><span className="theme-label">{dark ? '라이트' : '다크'}</span></button>
  </>;
}
