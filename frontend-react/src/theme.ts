// 인라인 스크립트를 사용하지 않고 첫 렌더 전에 저장된 화면 모드를 적용한다.
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const pick = (value: string | null, allowed: string[]) => value && allowed.includes(value) ? value : allowed[0];
const root = document.documentElement.dataset;
root.design = pick(read('smoa-design-v2'), ['navy', 'sage', 'sand', 'slate', 'black']);
root.density = pick(read('smoa-density'), ['balanced', 'spacious', 'compact']);
const theme = read('smoa-theme');
root.theme = theme === 'dark' || theme === 'light' ? theme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
