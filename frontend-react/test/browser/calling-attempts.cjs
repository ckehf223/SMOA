// npm run build:spring 후 node test/browser/calling-attempts.cjs. 모든 요청을 가상 응답으로 처리한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { me, respond } = require('./fixtures.cjs');
const origin = 'https://react.test', dist = path.join(__dirname, '../../dist-spring');
const sample = respond('/api/programs/callingAssign/assignments', new URLSearchParams(), {}).items[1].roundResults[1];
const call = (id, roundCode, roundLabel, result, notes) => ({
  ...sample, id: String(id), roundCode, roundLabel, result, notes, date: '2026-12-' + (16 + id), time: '13:15',
  details: result === '만픽' ? sample.details : undefined,
});
// 최신순 응답과 차수 순서가 다르다. 현재 시트에 없는 차수도 포함한다.
const attempts = [
  call(6, '2', '2차', '만픽', '약속 시간을 확인했습니다.'),
  call(5, '1', '1차', '재콜링 요청', '오후 통화 요청\n두 번째 메모'),
  call(4, 'EXTRA', '기타', '거절', '이전 기록'),
  call(3, '1', '1차', '부재', '첫 번째 메모'),
  call(2, '5', '5차', '부재', '추가 확인'),
  call(1, '001', '당일콜링', '부재', '당일 연락'),
];

async function run(browser, program, width, readOnly = false) {
  const mobile = width < 761, errors = [], base = '/api/programs/' + program;
  const page = await browser.newPage({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile,
    locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, args = url.searchParams;
    if (url.origin !== origin || req.method() !== 'GET') { errors.push(req.method() + ' ' + p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: me });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'fixture' } });
    if (p.endsWith('/assignments/defaults')) return route.fulfill({ json: { configured: true, members: [] } });
    if (p === base + '/items/2/attempts') return route.fulfill({ json: attempts });
    if (p.startsWith('/api/')) {
      const json = respond(p, args, {}) ?? {};
      if (p === base + '/options' && readOnly) Object.assign(json, { canWrite: false, canRecordAttempts: false });
      if (p === base + '/worksheet') json.items[1].attemptCount = attempts.length;
      return route.fulfill({ json });
    }
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });

  await page.goto(origin + '/#/' + program);
  const click = el => mobile ? el.tap() : el.click();
  const listView = mobile && program === 'callingSheet';
  const trigger = id => page.locator('[data-sheet-row-id="' + id + '"] .notion-result-history, [data-sheet-row-id="' + id + '"] .calling-sheet-history-button');
  if (listView) {
    await click(page.getByRole('button', { name: '가상대상2 콜링 열기' }));
    await click(page.locator('.calling-sheet-history-inline summary'));
  } else if (readOnly) {
    await click(page.getByRole('button', { name: /가상대상2 당일콜링 결과 이력/ }));
  } else await click(trigger(2));
  const history = page.getByRole('region', { name: '가상대상2 콜링 이력' });
  await history.waitFor();
  const box = mobile ? history : page.getByRole('dialog', { name: '가상대상2 · 콜링 이력' });
  assert.equal(await box.locator('select, [role=combobox]').count(), 0);
  assert.deepEqual(await history.getByRole('heading').allInnerTexts(), ['당일콜링', '1차', '2차', '5차', '기타']);
  const rounds = history.locator('section');
  assert.equal(await history.getByRole('article').count(), attempts.length);
  assert.deepEqual(await rounds.nth(1).locator('p').allInnerTexts(), [attempts[1].notes, attempts[3].notes]);
  assert.equal(await history.getByText('최신', { exact: true }).count(), 1);
  const latest = await rounds.nth(2).innerText();
  for (const value of ['최신', '만픽', '가상콜러', '2026-12-22', '13:15', '만남 2026-12-24 19:30', '가상역', '직장인', 'INFP']) {
    assert.ok(latest.includes(value), value);
  }
  if (listView) await history.scrollIntoViewIfNeeded();
  else if (mobile) await page.locator('.calling-sheet-history-panel').evaluate(el => el.scrollIntoView({ block: 'start', inline: 'nearest' }));
  const rect = await box.boundingBox();
  assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1, JSON.stringify(rect));
  assert.ok(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '가로 넘침');
  if (process.env.CALLING_SHOTS) {
    fs.mkdirSync(process.env.CALLING_SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(process.env.CALLING_SHOTS, 'attempts-' + program + '-' + width + '.png') });
  }
  if (!mobile) {
    await click(box.getByRole('button', { name: '닫기' }));
    await click(trigger(1));
    await page.getByText('저장된 콜링 기록이 없습니다.', { exact: true }).waitFor();
    assert.equal(await page.locator('.calling-history-dialog select').count(), 0);
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log(program, width, '전체 차수, 중복 통화, 최신 표시, 메모와 만남 정보 확인');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const width of [1366, 390, 320]) await Promise.all(['callingSheet', 'callingSheetNotion', 'callingAssign']
      .map(program => run(browser, program, width, program === 'callingSheet' && width === 1366)));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
