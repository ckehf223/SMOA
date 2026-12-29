// 각 업무의 첫 화면과 조회 동작을 가상 자료로 점검한다. 쓰기와 외부 요청은 차단한다.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'),
  { me, respond } = require('./fixtures.cjs');
const origin = 'https://react.test',
  dist = path.resolve(__dirname, '../../dist-spring');
async function visit(browser, id) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  page.setDefaultTimeout(12000);
  const hits = [],
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 64)));
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname;
    if (u.origin !== origin || req.method() !== 'GET') {
      errors.push('외부 요청 또는 저장 차단');
      return route.abort();
    }
    if (p.startsWith('/api/')) {
      hits.push(p);
      return route.fulfill({ json: p === '/api/auth/me' ? me : (respond(p, u.searchParams, {}) ?? {}) });
    }
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  try {
    if (id === 'callingDistribute')
      await page.addInitScript(() =>
        localStorage.setItem('smoa.calling-distribute.v1.test', JSON.stringify({ me: { id: '1', name: '가상콜러' } })),
      );
    await page.goto(origin + '/#/' + id);
    const root = page.locator('.program-page');
    await root.waitFor();
    await page.waitForLoadState('networkidle');
    if (id === 'dailyEvangelism') await root.locator('select').first().selectOption({ index: 1 });
    const actions = root.getByRole('button', {
      name:
        id === 'callingSheetNotion'
          ? /^새로고침$/
          : id === 'callingDistribute'
            ? /^최근 7일$/
            : /^(조회|새로고침|다시 조회|조회하기|검색|기간 조회|자료 조회|분석 조회|통계 조회|분석하기)$/,
    });
    const active = await actions.all();
    const ready = [];
    for (const action of active) if (await action.isEnabled()) ready.push(action);
    const from = hits.length;
    if (ready.length) {
      await Promise.all([
        ready[0].click(),
        page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/api/'), { timeout: 5000 }),
      ]);
      await page.waitForLoadState('networkidle');
    }
    const result = {
      id,
      opened: from,
      attempt: ready.length > 0,
      refetch: hits.slice(from).map((x) => x.split('/').at(-1)),
      errors,
    };

    return result;
  } catch (e) {
    return { id, error: String(e).slice(0, 128) };
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }),
    jobs = me.menus.map((m) => m.programId).filter((id) => id !== 'telegramSettings'),
    results = [];
  try {
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (jobs.length) {
          const id = jobs.shift();
          results.push(await visit(browser, id));
        }
      }),
    );
    const automatic = ['users', 'settings', 'permissions', 'programs', 'reports'];
    for (const item of results) {
      assert.ok(!item.error, item.id + ' ' + item.error);
      assert.deepEqual(item.errors, [], item.id);
      assert.ok(item.opened > 1, item.id);
      if (!automatic.includes(item.id)) assert.ok(item.refetch.length > 0, item.id + ' 조회 결과를 새로 요청해야 합니다.');
      if (item.id === 'dashboard')
        assert.equal(item.refetch.filter((x) => x === 'summary').length, 2, '이전 기간 비교 수치도 함께 갱신해야 합니다.');
    }
    console.log(results.length, '개 메뉴 열기,', results.filter((x) => x.refetch.length).length, '개 메뉴 재조회 통과');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
