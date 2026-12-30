// npm run build:spring 후 node test/browser/layout.cjs. API와 클립보드는 모두 가상으로 처리한다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring'), origin = 'https://react.test';

async function check(browser, width, height) {
  const mobile = width <= 600, errors = [];
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  await page.addInitScript(() => {
    // 각 주소의 최초 진입을 검사한다. 업무 탭 복원은 workspace.cjs에서 검증한다.
    sessionStorage.clear();
    localStorage.setItem('smoa.calling-distribute.v1.test', JSON.stringify({ me: { id: '1', name: '가상콜러' } }));
    localStorage.setItem('smoa.calling-sheet.layout.v1', 'table');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
      if (window.denyCopy) throw new Error('차단');
      window.copied = text;
    } } });
    document.execCommand = () => false;
  });
  let empty = false, failReport = false;
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== origin || req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (!p.startsWith('/api/')) return route.fulfill({ path: path.join(dist, p.startsWith('/assets/') ? p : 'index.html') });
    const body = respond(p, url.searchParams, { empty });
    if (p.endsWith('/callingManage/page')) {
      if (failReport) return route.fulfill({ status: 503, json: { message: '가상 보고 조회 실패' } });
      body.summary.report = '조회 기간 보고';
    }
    // 주간은 목록과 함께 받은 집계를 재사용하고 일일은 기준일로 다시 조회한다.
    if (p.endsWith('/callingManage/page') || p.endsWith('/callingManage/summary')) {
      const summary = p.endsWith('/page') ? body.summary : body;
      summary.byRound = [
        { roundLabel: '신규', count: 0, successes: 0, rate: null },
        { roundLabel: '1차', count: 3, successes: 0, rate: 0 },
        { roundLabel: '2차', count: 24, successes: 24, rate: 100 },
      ];
      summary.totals = { count: 27, successes: 24, rate: 100 * 24 / 27 };
      summary.connected = Array.from({ length: 24 }, (_, i) => ({ caller: '가상콜러', introducer: '가상인도자', personName: '가상대상' + i }));
    }
    if (p.endsWith('/callingDistribute/result-message')) return route.fulfill({ json: [
      { roundCode: '1', introducer: '가상인도자', target: '가상대상', result: '부재', time: '12:00' },
    ] });
    if (body === undefined) { errors.push(p); return route.fulfill({ status: 404, json: {} }); }
    return route.fulfill({ json: body });
  });
  const visit = async id => {
    await page.goto(origin + '/?screen=' + id + '#/' + id);
    await page.locator('[data-program-id="' + id + '"].program-page').waitFor();
  };
  const button = name => page.getByRole('button', { name, exact: true }).first();
  const popup = page.locator('dialog[open]').last();
  const close = async () => { await page.keyboard.press('Escape'); await popup.waitFor({ state: 'hidden' }); };
  const fit = async () => {
    await popup.waitFor();
    assert.ok(await popup.evaluate(d => {
      const r = d.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && d.scrollWidth <= d.clientWidth + 1;
    }), width + 'px 팝업 경계');
  };
  try {
    await visit('callingManage');
    await button('결과 보고 복사').click();
    const preview = popup.locator('.calling-report-preview'), date = popup.locator('input[aria-label="기준일"]');
    await page.waitForFunction(() => document.querySelector('.calling-report-preview')?.value.includes('가상대상23'));
    await fit();
    assert.ok(await popup.evaluate(d => {
      const box = s => d.querySelector(s).getBoundingClientRect();
      return box('h2').left >= d.getBoundingClientRect().left + 12 &&
        box('textarea').left >= d.getBoundingClientRect().left + 12 &&
        box('textarea').bottom <= box('.calling-dialog-foot button').top &&
        box('.calling-dialog-foot button').bottom <= d.getBoundingClientRect().bottom;
    }), width + 'px 제목과 미리보기 여백 및 버튼 위치');
    for (const [mode, expected] of [['일일 결과', /가상콜러\/가상인도자\/가상대상23/], ['주간 결과', /12\.19 ~ 12\.25/], ['조회 기간', /^조회 기간 보고$/]]) {
      await button(mode).click();
      const copy = button(mode + ' 복사');
      await copy.click();
      await popup.getByText('보고 내용을 복사했습니다.').waitFor();
      const text = await preview.inputValue();
      assert.match(text, expected);
      if (mode !== '조회 기간') {
        assert.deepEqual(text.split('\n').filter(line => line.startsWith('✔️')), [
          '✔️1차콜링 3건 중 0건 연결', '✔️2차콜링 24건 중 24건 연결',
        ]);
      }
      assert.equal(await page.evaluate(() => window.copied), text);
      assert.equal(await preview.evaluate(el => el.scrollTop), 0);
      await preview.evaluate(el => { el.scrollTop = el.scrollHeight; });
    }
    await button('일일 결과').click();
    await date.fill('2026-02-30');
    assert.equal(await preview.inputValue(), '');
    assert.ok(await button('일일 결과 복사').isDisabled());
    await date.fill('20261223');
    await button('기준일 달력 열기').click();
    await page.getByRole('gridcell', { name: /2026-12-22/ }).click();
    await page.waitForFunction(() => document.querySelector('.calling-report-preview')?.value.includes('12.22'));
    await page.evaluate(() => { window.denyCopy = true; });
    await button('일일 결과 복사').click();
    await popup.getByText(/직접 복사해 주세요/).waitFor();
    assert.ok(await preview.evaluate(t => t.selectionStart === 0 && t.selectionEnd === t.value.length));
    await close();
    for (const name of ['콜링 기록 추가', '수정']) {
      await button(name).click();
      await fit();
      assert.ok(await popup.locator('.calling-editor').evaluate(e => parseFloat(getComputedStyle(e).paddingLeft) >= 12));
      await close();
    }
    // 새 기간 조회에 실패하면 이전 집계에 새 날짜를 붙이거나 복사·내보내지 않는다.
    const caption = page.locator('#calling-report-title + p'), initial = await caption.innerText();
    failReport = true;
    await button('어제').click();
    await page.locator('.calling-results').getByText(/가상 보고 조회 실패/).waitFor();
    assert.equal(await caption.innerText(), initial);
    for (const name of ['결과 보고 복사', '결과 보고 엑셀']) assert.ok(await button(name).isDisabled());
    failReport = false;
    await button('조회').click();
    await caption.filter({ hasText: /^조회 기간 2026-12-22$/ }).waitFor();
    assert.ok(await button('결과 보고 복사').isEnabled());
    await visit('callingDistribute');
    await button('문자 복사').click();
    await button('복사').click();
    await popup.getByText('복사했습니다.').waitFor();
    assert.match(await page.evaluate(() => window.copied), /가상대상\/12\/부재/);
    await popup.locator('input[aria-label="콜링일"]').fill('2026-');
    assert.ok(await button('복사').isDisabled());
    await close();
    await visit('goals');
    await button('구역 목표 입력').click();
    await fit();
    assert.ok(await popup.evaluate(d => {
      const scope = d.querySelector('select[name=scope]');
      return (innerWidth > 540 || scope.offsetWidth >= d.querySelector('.goal-dialog-fields').clientWidth - 2) &&
        [...d.querySelectorAll('.goal-entry-grid input')].every(input => input.getBoundingClientRect().right < input.parentElement.getBoundingClientRect().right);
    }), '목표 선택과 숫자 입력칸');
    await close();
    for (const id of ['stages', 'reports']) {
      await visit(id);
      const dates = page.locator('.program-page .smoa-date-text:visible');
      await dates.first().waitFor();
      assert.ok(await dates.evaluateAll(inputs => inputs.every(el => el.scrollWidth <= el.clientWidth + 1)), id + ' 날짜 잘림');
    }
    if (width === 320 || width === 1366) {
      await visit('afterOrganizer');
      for (const name of ['상세 보기', '보고 등록']) {
        await button(name).click();
        await fit();
        assert.ok(await popup.evaluate(d => document.activeElement === d.querySelector('h3') && d.scrollTop === 0), '사후 창의 시작 위치');
        await close();
      }
      await visit('stagePerformance');
      await page.getByRole('button', { name: /산정 내역/ }).first().click();
      await popup.locator('tbody tr').first().waitFor();
      await fit();
      await close();
    }
    if (width === 1366) {
      await visit('people');
      await button('대상자 등록').click();
      const editor = page.locator('dialog[open]').first();
      await editor.locator('.target-editor-member-button').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const y = (await editor.boundingBox()).y;
      await editor.locator('.target-editor-member-button').first().click();
      await page.locator('dialog[open]').nth(1).waitFor();
      assert.equal((await editor.boundingBox()).y, y);
      await page.keyboard.press('Escape');
      await close();
    }
    empty = true;
    for (const id of ['callingSheet', 'people', 'history']) {
      await visit(id);
      const message = page.locator('.grid-empty-message').first();
      await message.waitFor();
      for (const right of [false, true]) {
        assert.ok(await message.evaluate((el, end) => {
          const view = el.closest('.table-scroll-viewport');
          view.scrollLeft = end ? view.scrollWidth : 0;
          const r = el.getBoundingClientRect(), v = view.getBoundingClientRect();
          return r.width > 80 && r.left >= v.left - 1 && r.right <= v.right + 1;
        }, right), id + ' 빈 결과 위치 ' + width);
      }
    }
    assert.deepEqual(errors, []);
    console.log(width + 'px 팝업·보고 복사·날짜·빈 결과 통과');
  } catch (error) {
    if (errors.length) console.error(errors);
    throw error;
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const [w, h] of [[320, 568], [390, 844], [740, 360], [768, 1024], [1280, 720], [1366, 1080]]) await check(browser, w, h);
  } finally { await browser.close(); }
})();
