// npm run build:spring 후 node test/browser/menu.cjs. 모든 요청은 가상 세션으로 처리한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test';
const savePath = '/api/auth/menu-favorites';

async function run(browser, width) {
  const mobile = width <= 760, errors = [], changes = [];
  const page = await browser.newPage({ viewport: { width, height: 820 }, locale: 'ko-KR', isMobile: mobile,
    hasTouch: mobile, colorScheme: width === 390 || width === 768 ? 'dark' : 'light' });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  let favorites = [], fail = false;
  const menus = me.menus.map(menu => menu.programId === 'dashboard' ? { ...menu, group: '' } : menu);
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== origin) { errors.push(url.origin); return route.abort(); }
    if (p === savePath && req.method() === 'POST') {
      const { key, selected } = req.postDataJSON();
      if (req.headers()['x-csrf-token'] !== 'fixture') errors.push('CSRF 누락');
      changes.push({ key, selected });
      if (fail) return route.fulfill({ status: 409, json: { message: '저장 실패 테스트' } });
      favorites = selected ? [...new Set([...favorites, key])] : favorites.filter(k => k !== key);
      return route.fulfill({ json: favorites });
    }
    if (req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: { ...me, menus, menuFavorites: favorites } });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'fixture' } });
    if (p.startsWith('/api/')) return route.fulfill({ json: respond(p, url.searchParams, {}) ?? {} });
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  const search = page.getByRole('searchbox', { name: '메뉴 검색' }), nav = page.locator('#nav');
  const sidebar = page.locator('#sidebar');
  const button = (name, area = nav) => area.getByRole('button', { name, exact: true });
  const saved = nav.locator('.nav-favorites'), heading = saved.locator('button.nav-section');
  const open = async () => {
    if (mobile) await page.getByRole('button', {name:'메뉴 열기'}).tap();
    await search.waitFor();
  };
  const shot = async name => {
    if (process.env.MENU_SHOTS) {
      fs.mkdirSync(process.env.MENU_SHOTS, { recursive: true });
      await sidebar.screenshot({ path: path.join(process.env.MENU_SHOTS, name + '-' + width + '.png') });
    }
    assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '가로 스크롤');
  };
  const star = async locator => {
    const response = page.waitForResponse(r => new URL(r.url()).pathname === savePath);
    if (mobile) await locator.tap(); else await locator.click();
    await response;
  };
  await page.goto(origin + '/#/dashboard');
  await page.locator('#main .program-page').waitFor();
  await open();
  await heading.click();
  await saved.getByText(/오른쪽 별/).waitFor();
  await search.click();
  assert.equal(await search.evaluate(el => getComputedStyle(el).boxShadow), 'none');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await search.fill('콜링');
  await shot('search');
  assert.equal(await nav.getByRole('link').count(), menus.filter(m => (m.name + m.group).includes('콜링')).length);
  assert.equal(await saved.count(), 0);
  await search.fill('ㅋㄹㅅㅌ');
  assert.equal(await nav.getByRole('link').count(), 2);
  const item = button('콜링시트 즐겨찾기');
  if (mobile) assert.ok((await item.boundingBox()).width >= 44);
  await star(item);
  await item.and(page.locator('[aria-pressed="true"]')).waitFor();
  assert.equal(await search.inputValue(), 'ㅋㄹㅅㅌ');
  await star(button('콜링 업무 즐겨찾기'));
  assert.deepEqual(changes, [{key:'callingSheet',selected:true},{key:'group:콜링 / 콜링 업무',selected:true}]);
  assert.equal(page.url(), origin + '/#/dashboard');
  await search.fill('결과없음');
  await nav.getByText('검색 결과가 없습니다.').waitFor();
  assert.equal(await nav.getByRole('link').count(), 0);
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');
  assert.equal(await button('콜링').getAttribute('aria-expanded'), 'false');
  await saved.getByRole('link',{ name:'콜링시트', exact:true }).waitFor();
  await shot('favorites');
  await page.reload();
  await open();
  await saved.getByRole('link', { name:'콜링시트', exact:true }).click();
  await page.locator('#main [data-program-id="callingSheet"]').waitFor();
  await open();
  await button('콜링 업무', saved).click();
  await saved.getByRole('link',{ name:'내 콜링' }).waitFor();
  await star(button('콜링 업무 즐겨찾기', saved));
  await star(button('콜링시트 즐겨찾기', saved));
  await saved.getByText(/오른쪽 별/).waitFor();
  assert.deepEqual(favorites, []);
  await search.fill('전도일보');
  fail = true;
  await star(button('전도일보 즐겨찾기'));
  await page.locator('.toast.error').waitFor();
  assert.equal(await button('전도일보 즐겨찾기').getAttribute('aria-pressed'), 'false');
  await page.getByRole('button', { name:'검색어 지우기' }).click();
  assert.equal(await search.inputValue(), '');
  await search.fill('콜링시트');
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  assert.equal(await nav.locator('.nav-highlight').getAttribute('data-program-id'), 'callingSheetNotion');
  await search.press('Enter');
  await page.locator('#main [data-program-id="callingSheetNotion"]').waitFor();
  if (mobile) assert.equal(await sidebar.isVisible(), false);
  await open();
  assert.equal(await search.inputValue(), '');
  await search.fill('대시보드');
  await nav.getByRole('link', {name:'대시보드'}).click();
  await page.locator('#main [data-program-id="dashboard"]').waitFor();
  assert.deepEqual(errors, []);
  console.log(width, '검색·초성·접힘 복원·즐겨찾기 저장/해제/실패·키보드·이동 통과');
  await page.close();
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try { await Promise.all([320, 390, 768, 1366].map(width => run(browser, width))); }
  finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
