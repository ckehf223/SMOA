// npm run build:spring 후 node test/browser/calling-safe-assign.cjs. 실제 서버 요청은 허용하지 않는다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const origin = 'https://react.test', dist = path.join(__dirname, '../../dist-spring');
const base = '/api/programs/callingAssign';

async function run(browser, width) {
  const mobile = width < 800, errors = [], posted = [];
  const page = await browser.newPage({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'ko-KR',
    isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  const template = respond(base + '/worksheet', new URLSearchParams(), {}).items[0];
  const sample = { ...template, rounds: [], roundResults: {}, roundRevisions: {}, callStatus: '0차', callResult: '부재' };
  const rows = [
    { ...sample, id: '1', targetName: '가상이력', attemptCount: 1, roundResults: { 3: { result: '부재' } }, roundRevisions: { 3: 'r3' } },
    { ...sample, id: '2', targetName: '가상이관', roundMigrated: { 5: '부재' } },
    { ...sample, id: '3', targetName: '가상중복', assignmentDuplicate: true, callResult: '비합',
      rounds: [{ ...template.rounds[1], code: '1', label: '1차', callerName: '기존담당' }],
      roundMigrated: { 1: '비합' }, roundBeforeMerge: { 1: '부재' } },
  ];
  const pending = { ...sample, id: '4', targetName: '가상미진행', assignmentDuplicate: true,
    rounds: [{ ...template.rounds[1], code: '4', label: '4차' }], roundRevisions: { 3: 'prev' } };
  const conflict = '중복 여부를 확인한 뒤 배분하세요.';
  await page.route('**/*', route => {
    const request = route.request(), url = new URL(request.url()), p = url.pathname, q = url.searchParams;
    if (url.origin === origin && p === base + '/assignments' && request.method() === 'POST') {
      posted.push(request.postDataJSON().items);
      rows[0].assignmentDuplicate = true;
      return route.fulfill({ status: 409, json: { code: 'DUPLICATE_ASSIGNMENT', message: conflict } });
    }
    if (url.origin !== origin || request.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: me });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'fixture' } });
    if (p === base + '/assignments/defaults') return route.fulfill({ json: { configured: true, members: [{ id: '1', name: '가상담당' }] } });
    if (p === base + '/assignments') return route.fulfill({ json: { items: [], total: 0 } });
    if (p === base + '/worksheet') {
      const items = q.get('pending') === 'only' ? [pending] : rows;
      return route.fulfill({ json: { items, total: items.length, size: 50, page: 1, pendingTotal: 1, pendingCallers: [] } });
    }
    if (p.startsWith('/api/')) return route.fulfill({ json: respond(p, q, {}) ?? {} });
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });

  const click = el => mobile ? el.tap() : el.click();
  const row = id => page.locator('[data-sheet-row-id="' + id + '"]');
  await page.goto(origin + '/#/callingAssign');
  await row(3).waitFor();
  assert.equal(await page.getByText(/중복 의심/).count(), 0);
  assert.equal(await row(3).locator('.calling-sheet-round-owner').first().innerText(), '기존담당');
  assert.ok(await row(3).locator('.calling-sheet-round-owner').filter({ hasText: '—' }).count());
  assert.equal(await row(3).getByText('비합 (확정)', { exact: true }).getAttribute('title'), '통합 전 부재');
  assert.ok(await row(3).getByRole('checkbox').isDisabled());
  assert.equal(await row(3).locator('button[data-calling-round]').count(), 0);
  assert.ok(await row(1).getByText('3차', { exact: true }).count());
  assert.ok(await row(2).getByText('5차', { exact: true }).count());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (process.env.CALLING_SHOTS) {
    fs.mkdirSync(process.env.CALLING_SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(process.env.CALLING_SHOTS, 'safe-assign-' + width + '.png') });
  }
  await click(page.getByRole('checkbox', { name: '이 페이지 모두 선택' }));
  await click(page.getByRole('button', { name: '선택한 2건 배분' }));
  const dialog = page.getByRole('dialog', { name: '배분하기' });
  await dialog.getByText('가상이력').waitFor();
  assert.equal(await dialog.locator('.cd-round').innerText(), '4차');
  await click(dialog.getByRole('checkbox', { name: /제외 1건 보기/ }));
  assert.equal(await dialog.getByText('가상중복').count(), 0);
  await dialog.getByText('5차까지 완료').waitFor();
  await click(dialog.getByRole('button', { name: '미리보기', exact: true }));
  await click(dialog.getByRole('button', { name: '1건 확정' }));
  await page.locator('.toast').filter({ hasText: conflict }).waitFor();
  await row(1).locator('.calling-sheet-pick:disabled').waitFor();
  assert.equal(await page.getByText(/중복 의심/).count(), 0);
  assert.deepEqual(posted, [[{ id: '1', code: '4', callerEmployeeId: '1', roundRevisions: { 3: 'r3' }, rowVersion: sample.rowVersion }]]);

  await click(page.getByRole('button', { name: /미진행\s*1건/ }));
  const item = page.locator('.pending-call-list li');
  await item.getByText('가상미진행').waitFor();
  assert.equal(await item.getByText(/중복 의심/).count(), 0);
  assert.ok(await item.getByRole('button', { name: '콜링자 변경' }).isDisabled());
  assert.ok(await item.getByRole('button', { name: '결과 입력' }).isEnabled());
  assert.ok(await item.getByRole('button', { name: '배분 취소' }).isEnabled());
  await click(item.getByRole('checkbox'));
  assert.ok(await page.locator('.pending-bulk').getByRole('button', { name: '콜링자 변경' }).isDisabled());
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width, '최고 차수 표시·다음 배분·5차 완료·중복 제외·동시 변경 안내·미진행 변경 제한 확인');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try { await Promise.all([1366, 390].map(width => run(browser, width))); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
