// 전용 화면은 외부 접속 대신 테스트 요청만 사용한다. 시스템 클립보드도 사용하지 않는다.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '../../../frontend');
const origin = 'https://viewer.test';

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 740 : 850 },
    locale: 'ko-KR', isMobile: width < 600, serviceWorkers: 'block' });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  const password = randomUUID(), token = randomUUID(), phone = '00000001111';
  const item = { applicationId: randomUUID(), name: '가상 신청인', districtName: '가상 구역', phoneLast4: phone.slice(-4),
    gender: '남', location: '가상 역', referral: '가상 인도자', submittedAt: '2026-10-25T01:10:00Z' };
  let enabled = false, granted = false, active = false, copies = 0, query, block = false;
  const username = '가상 인도자', personal = randomUUID().slice(0, 8);
  let changeRequired = false, sessionKey, credential = password;
  const status = () => ({ active, enabled, changeRequired, sessionKey, name: active || changeRequired ? username : null });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      async write(items) {
        if (window.manual) throw new Error('manual');
        window.copied = await (await items[0].getType('text/plain')).text();
      },
      async writeText(text) { if (window.manual) throw new Error('manual'); window.copied = text; },
    } });
  });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const deny = () => { errors.push('Unexpected request'); return route.abort(); };
    if (url.origin !== origin || url.search) return deny();
    if (p.startsWith('/assets/') || p === '/applications') {
      return route.fulfill({ path: path.join(root, p === '/applications' ? 'applications.html' : p), headers: { 'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" } });
    }
    const reply = (json, status = 200) => route.fulfill({ json, status });
    if (p === '/api/auth/csrf') return reply({ token, headerName: 'X-CSRF-TOKEN' });
    if (!p.startsWith('/api/application-viewer/')) return deny();
    const key = p.split('/').pop();
    if (key === 'session') return reply(status());
    if (req.method() !== 'POST' || req.headers()['x-csrf-token'] !== token) return deny();
    const body = req.postDataJSON();
    if (['page', 'detail', 'copy', 'password'].includes(key) && req.headers()['x-viewer-session'] !== sessionKey) return deny();
    if (key === 'login') {
      const ok = enabled && granted && body.username === username && body.password === credential;
      changeRequired = ok && credential === password;
      active = ok && !changeRequired;
      sessionKey = ok ? randomUUID() : undefined;
      return reply(status(), ok ? 200 : 401);
    }
    if (key === 'password') {
      if (!changeRequired && (!active || body.currentPassword !== credential)) return reply({ code: 'VIEWER_CURRENT_PASSWORD' }, 400);
      if (body.newPassword === password) return reply({ code: 'VIEWER_REUSE' }, 400);
      if (body.newPassword.length < 8) return deny();
      credential = body.newPassword;
      active = true;
      changeRequired = false;
      sessionKey = randomUUID();
      return reply(status());
    }
    if (key === 'logout') {
      active = false;
      return route.fulfill({ status: 204 });
    }
    if (!active) return reply({}, 401);
    if (key === 'page') {
      query = body;
      return reply({ items: [item], page: Number(body.page), size: Number(body.size), total: 26 });
    }
    if (body.applicationId !== item.applicationId || Object.keys(body).length !== 1) return deny();
    if (key === 'detail') return reply({ ...item, phone, plans: { selected: ['가상 계획'] }, notes: '<img src=x>가상 비고' });
    if (key === 'copy') {
      copies++;
      return block ? reply({}, 429) : reply({ phone });
    }
    return deny();
  });
  await page.goto(origin + '/applications');
  await page.locator('#retry').waitFor();
  assert.equal(page.url(), origin + '/applications');
  assert.equal(await page.locator('#login').isVisible(), false);
  enabled = true;
  await page.locator('#retry').click();
  const signIn = async value => {
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(value);
    await page.locator('#login [type=submit]').click();
  };
  if (process.env.VIEWER_SHOTS) await page.screenshot({ path: path.join(process.env.VIEWER_SHOTS, 'login-' + width + '.png') });
  await signIn(password);
  await page.locator('#login-error').filter({ hasText: '열람 권한' }).waitFor();
  assert.equal(await page.locator('#viewer').isVisible(), false);
  assert.equal(await page.locator('#password-form').isVisible(), false);
  assert.equal(query, undefined);
  granted = true;
  await signIn(randomUUID());
  await page.locator('#login-error').waitFor();
  await signIn(password);
  await page.locator('#password-form').waitFor();
  assert.equal(query, undefined);
  assert.equal(await page.locator('#current-password').isVisible(), false);
  assert.equal(await page.locator('#viewer').isVisible(), false);
  const setPassword = async (value, confirm = value) => {
    await page.locator('#new-password').fill(value);
    await page.locator('#confirm-password').fill(confirm);
    await page.locator('#password-form [type=submit]').click();
  };
  await setPassword(personal.slice(0, 7));
  await page.getByText('비밀번호를 8자 이상 입력해 주세요.', { exact: true }).waitFor();
  await setPassword(personal, randomUUID());
  await page.getByText('새 비밀번호가 일치하지 않습니다.', { exact: true }).waitFor();
  await setPassword(password);
  await page.locator('#change-error').filter({ hasText: '초기 비밀번호' }).waitFor();
  assert.equal(query, undefined);
  await setPassword(personal);
  await page.locator('#rows .entry').waitFor();
  assert.equal(await page.locator('#viewer-name').innerText(), username + ' 님');
  assert.equal(await page.locator('#new-password').inputValue(), '');
  assert.equal(await page.locator('#referral').count(), 0);
  assert.equal(await page.locator('#title').innerText(), '여백 신청서');
  assert.deepEqual((await page.locator('#filters > label, .date-field > span[id], .actions button').allTextContents())
    .map(label => label.trim()), ['신청자 검색', '접수 시작일', '접수 종료일', '조회', '초기화']);
  assert.ok(!(await page.locator('body').innerText()).includes(phone));
  const from = page.getByRole('textbox', { name: '접수 시작일' });
  const to = page.getByRole('textbox', { name: '접수 종료일' });
  const calendar = page.locator('.smoa-calendar');
  await page.getByRole('button', { name: '접수 시작일 달력 열기' }).click();
  await calendar.getByText('오늘').click();
  assert.match(await from.inputValue(), /^\d{4}-\d{2}-\d{2}$/);
  await from.press('Alt+ArrowDown');
  await calendar.getByText('비우기').click();
  assert.equal(await from.inputValue(), '');
  await from.fill('20261025');
  await from.press('Tab');
  assert.equal(await from.inputValue(), '2026-10-25');
  await to.fill('2026-10-24');
  assert.equal(await page.locator('#filters').evaluate(el => el.checkValidity()), false);
  await to.fill('2026-10-26');
  await page.getByRole('button', { name: '접수 종료일 달력 열기' }).click();
  assert.ok(await calendar.locator('[data-day="2026-10-24"]').isDisabled());
  assert.ok(await calendar.evaluate(el => {
    const b = el.getBoundingClientRect();
    return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight;
  }));
  if (process.env.VIEWER_SHOTS) await page.screenshot({ path: path.join(process.env.VIEWER_SHOTS, 'dates-' + width + '.png') });
  await calendar.locator('[data-day="2026-10-25"]').click();
  assert.equal(await to.inputValue(), '2026-10-25');
  await page.locator('#keyword').fill(item.name);
  await page.locator('#filters [type=submit]').click();
  await page.locator('#rows .entry').waitFor();
  assert.deepEqual(query, { q: item.name, from: '2026-10-25', to: '2026-10-25', page: '1', size: '25' });
  if (process.env.VIEWER_SHOTS) await page.screenshot({ path: path.join(process.env.VIEWER_SHOTS, 'list-' + width + '.png') });
  await page.locator('#next').click();
  await page.waitForFunction(() => document.querySelector('#previous').disabled === false);
  assert.ok(!('referral' in query));
  assert.equal(query.page, '2');
  await page.locator('#filters [type=reset]').click();
  await page.locator('#rows .entry').waitFor();
  assert.deepEqual(query, { q: '', from: '', to: '', page: '1', size: '25' });
  assert.equal(await from.inputValue(), '');
  assert.equal(await to.inputValue(), '');
  assert.equal(await page.locator('#to').getAttribute('min'), '1900-01-01');
  await page.locator('#rows .entry').click();
  await page.locator('#copy').waitFor();
  assert.equal(copies, 0);
  assert.ok(await page.locator('#copy-message').isHidden());
  assert.ok((await page.locator('#answers').innerText()).includes(phone));
  assert.ok(!(await page.locator('#answers').innerText()).includes('끝 4자리'));
  assert.ok(!(await page.locator('#rows').innerText()).includes(phone));
  assert.equal(await page.locator('#answers img').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    document.querySelector('#detail').getBoundingClientRect().right <= innerWidth));
  if (process.env.VIEWER_SHOTS) await page.screenshot({ path: path.join(process.env.VIEWER_SHOTS, 'viewer-' + width + '.png') });
  await page.locator('#close').click();
  assert.ok(!(await page.locator('body').textContent()).includes(phone));
  await page.locator('#rows .entry').click();
  await page.locator('#copy').waitFor();
  assert.ok(await page.locator('#copy-message').isHidden());
  await page.locator('#copy').click();
  await page.waitForFunction(() => window.copied);
  await page.locator('#copy-message').filter({ hasText: '신청서 내용을 복사했습니다.' }).waitFor();
  const copied = await page.evaluate(() => window.copied);
  assert.ok([phone, item.name, item.location, '가상 계획', '가상 비고'].every(s => copied.includes(s)));
  assert.ok(!copied.includes(item.applicationId));
  assert.equal(copies, 1);
  await page.evaluate(() => { window.manual = true; });
  await page.locator('#copy').click();
  await page.locator('#copy-text').waitFor();
  assert.ok((await page.locator('#copy-text').inputValue()) === copied);
  block = true;
  await page.locator('#copy').click();
  await page.waitForFunction(() => document.querySelector('#copy-message').textContent.includes('많습니다'));
  assert.equal((await page.locator('#copy-text').inputValue()).length, 0);
  active = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('#login').waitFor();
  assert.equal(await page.locator('#rows .entry').count(), 0);
  assert.equal(await page.locator('#answers').textContent(), '');
  await signIn(personal);
  await page.locator('#rows .entry').waitFor();
  await page.locator('#change-password').click();
  await page.locator('#current-password').fill(randomUUID());
  const another = randomUUID();
  await setPassword(another);
  await page.locator('#change-error').filter({ hasText: '현재 비밀번호' }).waitFor();
  await page.locator('#current-password').fill(personal);
  await setPassword(another);
  await page.locator('#rows .entry').waitFor();
  await page.locator('#keyword').fill('임시 검색');
  await from.press('Alt+ArrowDown');
  await calendar.waitFor();
  granted = active = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('#login').waitFor();
  await calendar.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#keyword').inputValue(), '');
  assert.equal(await page.locator('#viewer-name').textContent(), '');
  assert.equal(await page.locator('#rows .entry').count(), 0);
  await signIn(another);
  await page.locator('#login-error').filter({ hasText: '열람 권한' }).waitFor();
  granted = true;
  await signIn(another);
  await page.locator('#rows .entry').waitFor();
  await page.locator('#logout').click();
  await page.locator('#login').waitFor();
  assert.equal(active, false);
  assert.ok(await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0));
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const width of [320, 390, 768, 1366]) await check(browser, width);
    console.log('Application viewer passed at 320, 390, 768 and 1366px');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
