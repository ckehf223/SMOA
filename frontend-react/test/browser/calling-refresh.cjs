// npm run build:spring 후 node test/browser/calling-refresh.cjs. 가상 응답만 사용한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring'), origin = 'https://react.test';

async function run(browser) {
  const page = await browser.newPage({ locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  page.setDefaultTimeout(10000);
  const errors = [], periods = [], days = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('smoa.calling-distribute.v1.test', JSON.stringify({ me: { id: '1', name: '가상콜러' } })));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, args = url.searchParams;
    if (url.origin !== origin || req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: me });
    if (p.endsWith('/callingDistribute/members')) return route.fulfill({ json: [{ id: '1', name: '가상콜러', regionCode: 'R1', districtCode: 'D1' }] });
    if (p.endsWith('/callingDistribute/worksheet')) {
      periods.push([args.get('callerEmployeeId'), args.get('assignedFrom'), args.get('assignedTo')]);
      const list = respond(p, args, {});
      list.items[0].targetName = '가상조회' + periods.length;
      list.items[0].rounds[1].assignedAt = '2026-12-23T01:00:00Z';
      return route.fulfill({ json: list });
    }
    if (p.endsWith('/callingDistribute/result-message')) {
      days.push([args.get('callerEmployeeId'), args.get('from'), args.get('to')]);
      if (days.length === 2) return route.fulfill({ status: 503, json: { message: '가상 문자 조회 실패' } });
      return route.fulfill({ json: [{ roundCode: '1', regionCode: 'R1', districtCode: 'D1', target: '가상문자' + days.length, result: '부재' }] });
    }
    if (p.startsWith('/api/')) return route.fulfill({ json: respond(p, args, {}) ?? {} });
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const row = number => button('가상조회' + number + ' 1차 결과 입력').waitFor();
  await page.goto(origin + '/#/callingDistribute');
  await row(1);
  await button('최근 7일').click();
  await row(2);
  await button('오늘').click();
  await row(3);
  await button('최근 7일').click();
  await row(4);
  await button('가상콜러 · 콜링자 바꾸기').click();
  await page.locator('dialog[open] button[data-member="1"]').click();
  await row(5);
  const today = ['1','2026-12-23','2026-12-23'], week = ['1','2026-12-17','2026-12-23'];
  assert.deepEqual(periods, [week, week, today, week, week]);

  await button('문자 복사').click();
  const dialog = page.getByRole('dialog', { name: '내 콜링 문자' });
  const message = number => page.waitForFunction(n => document.querySelector('dialog[open] textarea')?.value.includes('가상문자' + n), number);
  await message(1);
  await button('오늘', dialog).click();
  await dialog.locator('[role=status]').filter({ hasText: /실패|오류|다시|잠시/ }).waitFor();
  assert.equal(await dialog.locator('textarea').count(), 0);
  assert.ok(await button('복사', dialog).isDisabled());
  await button('오늘', dialog).click();
  await message(3);
  await button('어제', dialog).click();
  await message(4);
  await button('어제', dialog).click();
  await message(5);
  const yesterday = ['1','2026-12-22','2026-12-22'];
  assert.deepEqual(days, [today, today, today, yesterday, yesterday]);
  assert.deepEqual(errors, []);
  console.log('내 콜링 동일 기간·콜링자 재조회, 캐시 기간 재선택, 문자 동일 날짜 재시도 및 이전 문자 복사 차단 통과');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
