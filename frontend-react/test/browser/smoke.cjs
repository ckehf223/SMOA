// 서버와 DB 없이 화면이 열리는지만 본다. /api 응답은 테스트 브라우저 안에서 가상 자료로 바꿔치기하며 앱에는 들어가지 않는다.
// 실행: npm run dev 로 화면을 띄운 뒤  node test/browser/smoke.cjs [메뉴ID,...] [--shots 폴더] [--width 360,390]
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');

const args = process.argv.slice(2), option = name => args.includes(name) ? args[args.indexOf(name) + 1] : '';
const origin = process.env.SMOA_REACT_URL || 'http://127.0.0.1:5173', shots = option('--shots'), widths = (option('--width') || '360,390,768,1366').split(',').map(Number);
const chosen = args[0] && !args[0].startsWith('--') ? args[0].split(',') : me.menus.map(menu => menu.programId), empty = args.includes('--empty');

async function check(context, programId) {
  const page = await context.newPage(), problems = new Set(), blocked = [], pending = [];
  page.on('pageerror', error => problems.add('오류: ' + error.message.split('\n')[0]));
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) pending.push(Promise.all(message.args().map(arg => arg.jsonValue().catch(() => ''))).then(values => { const text = values.length ? values.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join(' | ') : message.text(); if (!text.startsWith('%o') || text.includes('화면 오류')) problems.add('콘솔: ' + text.replace(/\s+/g, ' ').slice(0, 420)); })); });
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const request = route.request(), url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method())) { blocked.push(request.method() + ' ' + url.pathname); return route.fulfill({ status: 403, json: { code: 'LOCAL_READ_ONLY', message: '차단' } }); }
    const body = respond(url.pathname, url.searchParams, { empty });
    if (body === undefined) { problems.add('응답 없음: ' + url.pathname); return route.fulfill({ status: 404, json: { code: 'NO_FIXTURE', message: '가상 응답이 없습니다.' } }); }
    return route.fulfill({ json: body });
  });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(`${origin}/${programId}`);
  await page.locator('.program-page').waitFor({ timeout: 10_000 }).catch(() => {});
  await page.waitForLoadState('networkidle');
  if (!await page.locator('.program-page').count()) problems.add('화면이 그려지지 않음');
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 768 ? 780 : 900 });
    await page.waitForTimeout(200);
    const wide = await page.evaluate(() => {
      const limit = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= limit + 1) return null;
      const scrolls = node => { for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible') return true; return false; };
      const culprit = [...document.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > limit + 1 && !scrolls(node)).slice(0, 3).map(node => node.tagName.toLowerCase() + '.' + String(node.className?.baseVal ?? node.className).replace(/\s+/g, '.'));
      return `${document.documentElement.scrollWidth}px ${culprit.join(' > ')}`;
    });
    if (wide) problems.add(`${width}px 가로 넘침: ${wide}`);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${programId}-${width}.png`), fullPage: true }); }
  }
  await Promise.all(pending);
  if (blocked.length) problems.add('쓰기 요청: ' + blocked.join(', '));
  await page.close();
  return [programId, [...problems]];
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), queue = [...chosen], results = [];
  await Promise.all(Array.from({ length: 8 }, async () => { const context = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul' }); for (let id; (id = queue.shift());) results.push(await check(context, id).catch(error => [id, ['검사 실패: ' + error.message.split('\n')[0]]])); }));
  await browser.close();
  const failed = results.filter(([, problems]) => problems.length);
  for (const [id, problems] of failed) console.log(`✗ ${id}\n    ${problems.join('\n    ')}`);
  console.log(`${results.length - failed.length}/${results.length} 화면 통과`);
  process.exitCode = failed.length ? 1 : 0;
})();
