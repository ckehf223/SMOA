// npm run build:spring 후 node test/browser/menu.cjs. 모든 요청은 가상 세션으로 처리한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test';
const savePath = '/api/auth/menu-favorites';

async function run(browser, width, height = 820) {
  const mobile = width <= 760, errors = [], changes = [];
  const page = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', isMobile: mobile,
    hasTouch: mobile, colorScheme: width === 390 || width === 768 ? 'dark' : 'light' });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  let favorites = ['group:콜링'], fail = false, expired = false;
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
    if (p === '/api/auth/login' && req.method() === 'POST') {
      if (req.headers()['x-csrf-token'] !== 'fixture') errors.push('로그인 CSRF 누락');
      return route.fulfill({ status: 401, json: { code: 'OTP_INVALID' } });
    }
    if (p === '/api/auth/otp-policy') return route.fulfill({ json: { required: true } });
    if (p === '/api/auth/me' && expired) return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED' } });
    if (req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: { ...me, menus, menuFavorites: favorites } });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'fixture' } });
    if (p.startsWith('/api/')) return route.fulfill({ json: respond(p, url.searchParams, {}) ?? {} });
    const file = path.join(dist, p.startsWith('/assets/') || p === '/login.html' ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  const search = page.getByRole('searchbox', { name: '메뉴 검색' }), nav = page.locator('#nav');
  const sidebar = page.locator('#sidebar');
  const button = (name, area = nav) => area.getByRole('button', { name, exact: true });
  const menuTab = page.getByRole('tab', { name: '메뉴', exact: true });
  const favTab = page.getByRole('tab', { name: '즐겨찾기', exact: true });
  const open = async () => {
    if (mobile) await page.getByRole('button', {name:'메뉴 열기'}).tap();
    await menuTab.waitFor();
  };
  const shot = async (name, target = sidebar) => {
    if (process.env.MENU_SHOTS) {
      fs.mkdirSync(process.env.MENU_SHOTS, { recursive: true });
      await target.screenshot({ path: path.join(process.env.MENU_SHOTS, name + '-' + width + '.png') });
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '화면 가로 넘침');
    if (target === sidebar) assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '메뉴 가로 넘침');
  };
  const star = async locator => {
    const response = page.waitForResponse(r => new URL(r.url()).pathname === savePath);
    if (mobile) await locator.tap(); else await locator.click();
    await response;
  };
  const checkLogin = async name => {
    await page.locator('.login-panel #otp:enabled').waitFor();
    await page.locator('.login-panel button[type="submit"]:enabled').waitFor();
    assert.equal(await page.locator('.auth-art, .auth-tools, .intro').count(), 0);
    const box = await page.locator('.auth-card').boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 2);
    assert.ok(box.y + box.height <= height + 1, '로그인 버튼까지 화면에 표시');
    if (box.height + 44 <= height) assert.ok(Math.abs(box.y + box.height / 2 - height / 2) < 2);
    else assert.ok(box.y >= 0, '낮은 화면에서 양식 위가 잘림');
    await shot(name, page);
    await page.locator('#username').fill('fixture');
    await page.locator('#password').fill('synthetic');
    await page.locator('.password-visibility').click();
    assert.equal(await page.locator('#password').getAttribute('type'), 'text');
    await page.locator('#otp').fill('123456');
    await page.locator('button[type="submit"]').click();
    await page.locator('[role="alert"]').filter({hasText:'6자리'}).waitFor();
    assert.equal(await page.locator('#password').inputValue(), '');
    assert.equal(await page.locator('#otp').inputValue(), '');
  };
  await page.goto(origin + '/login.html');
  await checkLogin('login');
  await page.goto(origin + '/index.html#/dashboard');
  await page.locator('#main .program-page').waitFor();
  assert.equal(page.url(), origin + '/');
  const currentStar = page.locator('.screen-favorite');
  const header = page.locator('.topbar');
  assert.equal(await currentStar.getAttribute('aria-pressed'), 'false');
  if (mobile) assert.ok((await currentStar.boundingBox()).width >= 44);
  await open();
  if (!mobile) {
    await button('메뉴 접기', sidebar).click();
    await page.locator('.nav-rail').hover();
    await page.getByRole('button',{name:'메뉴 열기'}).focus();
    assert.equal(await sidebar.isVisible(), false);
    await page.getByRole('button',{name:'메뉴 열기'}).click();
    await search.waitFor();
  }
  await favTab.click();
  await nav.getByText(/오른쪽 위 별/).waitFor();
  assert.equal(await nav.locator('a').count(), 0);
  await favTab.press('ArrowLeft');
  await search.click();
  assert.equal(await search.evaluate(el => getComputedStyle(el).boxShadow), 'none');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await search.fill('콜링');
  await shot('search');
  assert.equal(await nav.getByRole('link').count(), menus.filter(m => (m.name + m.group).includes('콜링')).length);
  assert.equal(await nav.locator('button[aria-pressed]').count(), 0);
  await search.fill('ㅋㄹㅅㅌ');
  assert.equal(await nav.getByRole('link').count(), 2);
  await search.fill('결과없음');
  await nav.getByText('검색 결과가 없습니다.').waitFor();
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');
  assert.equal(await button('콜링').getAttribute('aria-expanded'), 'false');
  await search.fill('콜링시트');
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  assert.equal(await nav.locator('.nav-highlight').getAttribute('data-program-id'), 'callingSheetNotion');
  await search.press('Enter');
  await page.locator('#main [data-program-id="callingSheetNotion"]').waitFor();
  assert.equal(page.url(), origin + '/');
  if (mobile) assert.equal(await sidebar.isVisible(), false);
  assert.deepEqual(await header.locator('.breadcrumb > *').allTextContents(), ['콜링','콜링 업무','콜링시트(노션)']);
  await star(currentStar);
  await header.locator('[aria-pressed="true"]').waitFor();
  assert.equal(await currentStar.getAttribute('aria-label'), '콜링시트(노션) 즐겨찾기');
  await shot('path', header);
  await open();
  await nav.locator('a[aria-current="page"][data-program-id]').waitFor();
  assert.equal(await nav.getByText('최근 열어본 메뉴').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('smoa:recent-programs:test')), null);
  await page.waitForFunction(() => {
    const list = document.querySelector('#nav').getBoundingClientRect();
    const current = document.querySelector('#nav a[aria-current="page"][data-program-id]').getBoundingClientRect();
    return current.top >= list.top - 1 && current.bottom <= list.bottom + 1;
  });
  await shot('menu');
  if (mobile) await button('메뉴 닫기', sidebar).click();
  await page.reload();
  await page.locator('#main [data-program-id="callingSheetNotion"]').waitFor();
  assert.equal(await currentStar.getAttribute('aria-pressed'), 'true');
  await open();
  await search.fill('대시보드');
  await nav.getByRole('link', {name:'대시보드'}).click();
  await page.locator('#main [data-program-id="dashboard"]').waitFor();
  await star(currentStar);
  await open();
  await favTab.click();
  assert.equal(await nav.getByRole('link').count(), 2);
  assert.equal(await nav.locator('button').count(), 0);
  await shot('favorites');
  await page.getByRole('searchbox',{name:'즐겨찾기 검색'}).fill('ㅋㄹ');
  assert.equal(await nav.getByRole('link').count(), 1);
  await nav.getByRole('link',{name:'콜링시트(노션)'}).click();
  await page.locator('#main [data-program-id="callingSheetNotion"]').waitFor();
  assert.equal(page.url(), origin + '/');
  await star(currentStar);
  await header.locator('[aria-pressed="false"]').waitFor();
  assert.deepEqual(changes, [{key:'callingSheetNotion',selected:true},{key:'dashboard',selected:true},{key:'callingSheetNotion',selected:false}]);
  fail = true;
  await star(currentStar);
  await page.locator('.toast.error').waitFor();
  assert.equal(await currentStar.getAttribute('aria-pressed'), 'false');
  await open();
  assert.equal(await nav.getByRole('link').count(), 1);
  await menuTab.click();
  await search.fill('전도일보');
  await page.getByRole('button', { name:'검색어 지우기' }).click();
  assert.equal(await search.inputValue(), '');
  expired = true;
  await page.reload();
  await checkLogin('expired');
  assert.deepEqual(errors, []);
  console.log(width, '첫 로그인·세션 만료·OTP·버튼 접기·검색·경로·별·즐겨찾기 탭·실패 복구 통과');
  await page.close();
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    await Promise.all([320, 390, 768, 1366].map(width => run(browser, width)));
    await Promise.all([run(browser, 360, 640), run(browser, 667, 375), run(browser, 844, 390)]);
  }
  finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
