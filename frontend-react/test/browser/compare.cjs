// 기존 화면과 React 화면을 같은 가상 응답으로 열어 보이는 글자를 줄 단위로 비교한다.
// node test/browser/compare.cjs [메뉴,메뉴] [--width 390] [--shots 폴더]   (React 개발 서버가 켜져 있어야 한다)
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const root = path.join(__dirname, '../../..'), args = process.argv.slice(2);
const option = name => { const at = args.indexOf(name); return at < 0 ? '' : args.splice(at, 2)[1]; };
const width = Number(option('--width') || 390), shots = option('--shots'), checkStyles = args.includes('--styles') && !!args.splice(args.indexOf('--styles'), 1);
const ids = args[0] ? args[0].split(',') : me.menus.map(menu => menu.programId);
const types = { '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8', '.html': 'text/html;charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const legacyFile = name => name.startsWith('/assets/design/') ? 'public/assets/' + path.basename(name)
  : name.startsWith('/assets/daily/') ? 'backend/build/resources/main/static' + name : /^\/(assets|pages)\//.test(name) ? 'frontend' + name : 'frontend/index.html';

async function open(browser, id, legacy) {
  const context = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul', viewport: { width, height: 900 } }), page = await context.newPage(), problems = new Set();
  page.on('pageerror', error => problems.add(error.message.split('\n')[0]));
  const api = route => {
    const url = new URL(route.request().url()), body = url.pathname === '/api/auth/me' ? me : respond(url.pathname, url.searchParams, {});
    return route.fulfill({ status: body === undefined ? 404 : 200, json: body ?? { message: '가상 응답 없음' } });
  };
  if (legacy) await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.host !== 'legacy.test') return route.abort();
    if (url.pathname.startsWith('/api/')) return api(route);
    const file = path.join(root, legacyFile(url.pathname));
    return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' }) : route.fulfill({ status: 404, body: '' });
  }); else await page.route(url => url.pathname.startsWith('/api/'), api);
  await page.goto(legacy ? 'http://legacy.test/#/' + id : (process.env.SMOA_REACT_URL || 'http://127.0.0.1:5173') + '/' + id).catch(error => problems.add(error.message));
  await page.waitForSelector('.program-page', { timeout: 15000 }).catch(() => problems.add('화면이 열리지 않음'));
  // 화면에는 보이지 않는 보조 선택 상자는 글자 비교에서 뺀다.
  await page.addStyleTag({ content: '.calling-result-native-value{display:none!important}' });
  let last = '', same = 0;
  for (let turn = 0; turn < 40 && same < 4; turn++) {
    await page.waitForTimeout(200);
    const text = await page.evaluate(() => (document.querySelector('main') ?? document.body).innerText);
    same = text === last && !/불러오는 중|조회하고 있습니다|조회하는 중|집계하고 있습니다/.test(text) ? same + 1 : 0; last = text;
  }
  // 기존 화면에만 걸리는 CSS 규칙을 찾아 빠진 클래스·이름 속성을 알아낸다.
  const styled = !checkStyles ? [] : await page.evaluate(() => [...document.styleSheets].flatMap(sheet => { const walk = rules => [...rules].flatMap(rule => [...(rule.selectorText ? [rule.selectorText] : []), ...(rule.cssRules && !rule.selectorText && (!rule.media || matchMedia(rule.media.mediaText).matches) ? walk(rule.cssRules) : [])]); try { return walk(sheet.cssRules); } catch { return []; } })
    .filter(selector => !/:(hover|focus|active|disabled|checked|placeholder)/.test(selector) && (() => { try { return [...document.querySelectorAll(selector.replace(/::[\w-]+(\([^)]*\))?/g, ''))].some(item => item.checkVisibility() && item.getClientRects().length && !item.closest('.calling-result-native-value')); } catch { return false; } })()));
  if (shots) await page.screenshot({ path: path.join(shots, `${id}-${width}-${legacy ? 'legacy' : 'react'}.png`), fullPage: true });
  if (shots) fs.writeFileSync(path.join(shots, `${id}-${width}-${legacy ? 'legacy' : 'react'}.txt`), last.replace(/\n+/g, '\n'));
  await context.close();
  return { lines: last.split(/[\n\t]+/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean), problems: [...problems], styled };
}
const extra = (left, right) => { const rest = [...right]; return left.filter(line => { const at = rest.indexOf(line); if (at < 0) return true; rest.splice(at, 1); return false; }); };

(async () => {
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }), queue = [...ids];
  let equal = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let id; (id = queue.shift());) {
      const old = await open(browser, id, true), now = await open(browser, id, false);
      const unstyled = [...new Set(old.styled)].filter(selector => !now.styled.includes(selector));
      if (unstyled.length) console.log(`\n[${id}] React에 걸리지 않는 규칙\n  ` + unstyled.join('\n  ').slice(0, 3000));
      const missing = extra(old.lines, now.lines), added = extra(now.lines, old.lines), order = !missing.length && !added.length && old.lines.join('\n') !== now.lines.join('\n');
      if (!missing.length && !added.length && !order && !old.problems.length && !now.problems.length) { equal++; continue; }
      console.log(`\n[${id}] 기존 ${old.lines.length}줄 · React ${now.lines.length}줄${order ? ' · 순서만 다름' : ''}`);
      if (missing.length) console.log('  기존에만: ' + missing.join(' | ').slice(0, 700));
      if (added.length) console.log('  React에만: ' + added.join(' | ').slice(0, 700));
      if (old.problems.length) console.log('  기존 오류: ' + old.problems.join(' | ').slice(0, 300));
      if (now.problems.length) console.log('  React 오류: ' + now.problems.join(' | ').slice(0, 300));
    }
  }));
  await browser.close();
  console.log(`\n${equal}/${ids.length} 화면의 글자가 같음 (${width}px)`);
})();
