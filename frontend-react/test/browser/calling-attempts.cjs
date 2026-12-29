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

async function checkDesktopPopup(page, dialog, opener, longNotes) {
  const { width, height } = page.viewportSize();
  const head = dialog.locator('.calling-history-head');
  async function checkBounds() {
    const rect = await dialog.boundingBox(), bar = await head.boundingBox();
    assert.ok(rect.width <= 421 && rect.height <= 421 && rect.x >= 0 && rect.y >= 0
      && rect.x + rect.width <= width + 1 && rect.y + rect.height <= height + 1, JSON.stringify(rect));
    assert.ok(bar.y >= rect.y - 1 && bar.y + bar.height <= rect.y + rect.height + 1, '이력 창 제목 유지');
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '이력 창 가로 넘침');
    return rect;
  }
  const rect = await checkBounds(), anchor = await opener.boundingBox();
  const side = await dialog.getAttribute('data-popover-placement');
  const gap = {
    left: anchor.x - rect.x - rect.width, right: rect.x - anchor.x - anchor.width,
    top: anchor.y - rect.y - rect.height, bottom: rect.y - anchor.y - anchor.height,
  }[side];
  assert.ok(gap >= -1 && gap <= 16, JSON.stringify({ side, gap, rect, anchor }));
  await dialog.getByRole('article').last().scrollIntoViewIfNeeded();
  if (longNotes) {
    assert.ok(await dialog.locator('.calling-history-scroll').evaluate(el => el.scrollTop > 0), '긴 메모는 목록 안에서만 스크롤');
  }
  assert.deepEqual(await checkBounds(), rect, '마지막 통화로 이동해도 이력 창 위치와 크기 유지');
  const handle = await head.boundingBox();
  await page.mouse.move(handle.x + handle.width / 3, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(width - 2, height - 2, { steps: 8 });
  await page.mouse.up();
  assert.equal(await dialog.getAttribute('data-popover-placement'), 'manual');
  const moved = await checkBounds();
  assert.ok(moved.x + moved.width >= width - 16 && moved.y + moved.height >= height - 16, '오른쪽 아래 경계까지 이동');
}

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
    if (p === base + '/items/3/attempts') return route.fulfill({ json: [] });
    if (p === base + '/items/2/attempts') return route.fulfill({ json: readOnly
      ? attempts.map(item => item.roundCode === '001' ? { ...item, notes: '긴 메모 확인\n'.repeat(40) } : item)
      : attempts });
    if (p.startsWith('/api/')) {
      const json = respond(p, args, {}) ?? {};
      if (p === base + '/options' && readOnly) Object.assign(json, { canWrite: false, canRecordAttempts: false });
      if (p === base + '/worksheet') {
        Object.assign(json.items[1], { attemptCount: attempts.length, roundMigrated: { 1: '이관 중복', 3: '부재' },
          roundRevisions: { 1: 'r1', 2: 'r2', 5: 'r5' } });
        json.items.push({ ...json.items[0], id: '3', targetName: '가상이관', roundMigrated: { 2: '거절' }, roundBeforeMerge: { 2: '부재' },
          attemptCount: 0, roundResults: {}, roundRevisions: {}, roundAttemptCounts: {} });
        json.total = json.items.length;
      }
      return route.fulfill({ json });
    }
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });

  await page.goto(origin + '/#/' + program);
  const click = el => mobile ? el.tap() : el.click();
  const listView = mobile && program === 'callingSheet';
  const trigger = id => page.locator('[data-sheet-row-id="' + id + '"] .notion-result-history, [data-sheet-row-id="' + id + '"] .calling-sheet-history-button');
  const opener = readOnly ? page.locator('button[aria-label^="가상대상2 당일콜링 결과 이력"]') : trigger(2);
  if (listView) {
    await click(page.getByRole('button', { name: '가상대상2 콜링 열기' }));
    await click(page.locator('.calling-sheet-history-inline summary'));
  } else await click(opener);
  const history = page.getByRole('region', { name: '가상대상2 콜링 이력' });
  await history.waitFor();
  const box = mobile ? history : page.getByRole('dialog', { name: '가상대상2 · 콜링 이력' });
  assert.equal(await box.locator('select, [role=combobox]').count(), 0);
  assert.deepEqual(await history.getByRole('heading').allInnerTexts(), ['당일콜링', '1차', '2차', '3차', '5차', '기타']);
  const rounds = history.locator('section');
  assert.equal(await history.getByRole('article').count(), attempts.length + 1);
  assert.equal(await history.getByText('노션 이관', { exact: true }).count(), 1);
  assert.equal(await history.getByText('이관 중복').count(), 0);
  assert.equal((await rounds.nth(3).getByRole('article').innerText()).replace(/\s+/g, ''), '부재노션이관');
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
    await checkDesktopPopup(page, box, opener, readOnly);
    await click(box.getByRole('button', { name: '닫기' }));
    await box.waitFor({ state: 'hidden' });
    assert.match(await trigger(2).innerText(), /7/);
    assert.match(await trigger(3).innerText(), /1/);
    await click(trigger(3));
    const migrated = page.getByRole('region', { name: '가상이관 콜링 이력' });
    await migrated.getByText('통합 전 부재').waitFor();
    assert.equal((await migrated.innerText()).replace(/\s+/g, ''), '2차거절통합전부재');
    await click(page.getByRole('dialog', { name: '가상이관 · 콜링 이력' }).getByRole('button', { name: '닫기' }));
    await migrated.waitFor({ state: 'hidden' });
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
