// Run with node test/scroll-position.browser.cjs. Supply PLAYWRIGHT_MODULE and
// CHROMIUM_PATH when Playwright/Chromium are installed outside this checkout.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'test-output/scroll-preservation-20261216');
const checks = [], errors = [];
const css = ['/assets/design/theme.css', '/assets/css/app.css', '/assets/css/desktop-details.css',
  '/assets/css/workspace-layout.css', '/assets/css/record-workspace.css', '/assets/css/daily-conversion.css',
  '/assets/css/workspace-details.css', '/assets/css/status-tabs.css'];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/fixture') {
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    return res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + (url.searchParams.has('app') ? css.map(href => '<link rel="stylesheet" href="' + href + '">').join('') : '')
      + '<style>html{scroll-behavior:auto}body{margin:0;overflow-anchor:none}#host{overflow-anchor:none}.utility-content{height:3000px;padding-top:80px;box-sizing:border-box}.utility-panel{width:240px;height:180px;overflow:auto}.utility-panel-content{width:1800px;height:1500px}</style>'
      + '<body><section class="program-page"><header class="page-head"><h1>가상 스크롤 검증</h1><div data-page-actions></div></header><div class="program-body" id="host"></div></section></body></html>');
  }
  const relative = url.pathname.startsWith('/assets/design/') ? 'public/assets/' + path.basename(url.pathname) : 'frontend' + url.pathname;
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
    res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css;charset=utf-8' : file.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'application/octet-stream');
    res.end(fs.readFileSync(file));
  } catch { res.writeHead(404).end(); }
});
const near = (actual, expected, message) => assert(Math.abs(actual - expected) <= 2, `${message}: ${actual} != ${expected}`);

async function utility(page) {
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  await page.evaluate(async () => {
    window.scrollUtility = await import('/assets/js/scroll-position.js');
    window.frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    window.pause = () => new Promise(resolve => setTimeout(resolve, 25));
    window.host = document.getElementById('host');
    window.markup = () => '<div class="utility-content"><div class="utility-panel" role="region" aria-label="가상 목록" data-scroll-key="fixture-list"><div class="utility-panel-content">가상 자료</div></div></div>';
    host.innerHTML = markup();
    host.style.setProperty('min-height', '20px', 'important');
    document.body.style.setProperty('min-height', '25px', 'important');
    await frames();
    document.querySelector('.utility-panel').scrollTo(240, 168);
    scrollTo(0, 1200);
    await frames();
  });
}

async function utilityCases(page, width) {
  await utility(page);
  let result = await page.evaluate(async () => {
    const before = scrollY;
    let during;
    const value = await scrollUtility.preserveScrollPosition(host, async () => {
      host.replaceChildren(document.createTextNode('조회 중'));
      await frames();
      during = scrollY;
      host.innerHTML = markup();
      return 42;
    });
    const panel = host.querySelector('.utility-panel');
    return { before, during, after: scrollY, left: panel.scrollLeft, top: panel.scrollTop, value,
      minHeight: host.style.getPropertyValue('min-height'), priority: host.style.getPropertyPriority('min-height'),
      bodyMin: document.body.style.getPropertyValue('min-height'), bodyPriority: document.body.style.getPropertyPriority('min-height') };
  });
  near(result.during, result.before, 'loading keeps document height');
  near(result.after, result.before, 'async document position');
  near(result.left, 240, 'replacement horizontal position');
  near(result.top, 168, 'replacement vertical position');
  assert.equal(result.value, 42);
  assert.equal(result.minHeight, '20px');
  assert.equal(result.priority, 'important');
  assert.equal(result.bodyMin, '25px');
  assert.equal(result.bodyPriority, 'important');
  checks.push({ width, flow: 'async-loading-and-replaced-scroll-panel', result });

  await utility(page);
  result = await page.evaluate(async () => {
    let message;
    try { await scrollUtility.preserveScrollPosition(host, async () => {
      host.textContent = '실패 안내'; await pause(); host.innerHTML = markup(); throw Error('fixture-error');
    }); } catch (error) { message = error.message; }
    return { message, y: scrollY, minHeight: host.style.minHeight, bodyMin: document.body.style.minHeight };
  });
  assert.equal(result.message, 'fixture-error');
  near(result.y, 1200, 'failed load position');
  assert.equal(result.minHeight, '20px');
  checks.push({ width, flow: 'error-restoration-and-cleanup', result });

  for (const event of ['wheel', 'touchstart', 'keydown']) {
    await utility(page);
    result = await page.evaluate(async event => {
      await scrollUtility.preserveScrollPosition(host, async () => {
        host.textContent = '조회 중';
        window.dispatchEvent(event === 'wheel' ? new WheelEvent('wheel', { deltaY: -400 })
          : event === 'keydown' ? new KeyboardEvent('keydown', { key: 'PageUp' }) : new Event('touchstart'));
        scrollTo(0, 300); await pause(); host.innerHTML = markup();
      });
      return { y: scrollY, minHeight: host.style.minHeight };
    }, event);
    near(result.y, 300, 'user movement ' + event);
    assert.equal(result.minHeight, '20px');
    checks.push({ width, flow: 'respects-' + event, result });
  }

  await utility(page);
  result = await page.evaluate(async () => {
    let immediate;
    await scrollUtility.preserveScrollPosition(host, async () => {
      window.dispatchEvent(new Event('smoa:navigation'));
      immediate = { minHeight: host.style.minHeight, bodyMin: document.body.style.minHeight };
      host.innerHTML = markup(); scrollTo(0, 0); await pause();
    });
    return { y: scrollY, minHeight: host.style.minHeight, immediate };
  });
  near(result.y, 0, 'navigation cancels old restoration');
  assert.equal(result.immediate.minHeight, '20px');
  assert.equal(result.immediate.bodyMin, '25px');
  checks.push({ width, flow: 'navigation-cancels-previous-view', result });

  await utility(page);
  result = await page.evaluate(async () => {
    let firstDone, secondDone;
    const firstGate = new Promise(resolve => { firstDone = resolve; });
    const secondGate = new Promise(resolve => { secondDone = resolve; });
    const first = scrollUtility.preserveScrollPosition(host, async () => { host.textContent = '첫 조회'; await firstGate; });
    const second = scrollUtility.preserveScrollPosition(host, async () => { host.textContent = '다음 조회'; await secondGate; host.innerHTML = markup(); });
    firstDone(); await first;
    const during = scrollY;
    secondDone(); await second;
    return { during, y: scrollY, minHeight: host.style.minHeight, priority: host.style.getPropertyPriority('min-height') };
  });
  near(result.during, 1200, 'overlapping pending operation keeps space');
  near(result.y, 1200, 'overlapping final operation position');
  assert.equal(result.minHeight, '20px');
  assert.equal(result.priority, 'important');
  checks.push({ width, flow: 'overlap-holds-and-cleanup', result });

  await utility(page);
  result = await page.evaluate(async () => {
    await scrollUtility.preserveScrollPosition(host, async () => { host.textContent = '결과 없음'; });
    return { y: scrollY, documentHeight: document.documentElement.scrollHeight, minHeight: host.style.minHeight };
  });
  near(result.y, 0, 'short final result clamps to valid position');
  assert(result.documentHeight < 950, 'loading space must be released');
  assert.equal(result.minHeight, '20px');
  checks.push({ width, flow: 'short-results-release-loading-space', result });

  await utility(page);
  result = await page.evaluate(async () => {
    const value = scrollUtility.preserveScrollDuring(host, () => { host.replaceChildren(); host.innerHTML = markup(); return 'sync-result'; });
    await frames();
    const panel = host.querySelector('.utility-panel');
    return { y: scrollY, left: panel.scrollLeft, top: panel.scrollTop, value, minHeight: host.style.minHeight };
  });
  near(result.y, 1200, 'sync rerender document');
  near(result.left, 240, 'sync rerender panel horizontal');
  near(result.top, 168, 'sync rerender panel vertical');
  assert.equal(result.value, 'sync-result');
  assert.equal(result.minHeight, '20px');
  checks.push({ width, flow: 'sync-render-and-return-value', result });

  await utility(page);
  result = await page.evaluate(async () => {
    const original = host.querySelector('.utility-panel');
    original.removeAttribute('data-scroll-key'); original.removeAttribute('aria-label');
    const second = original.cloneNode(true); original.after(second);
    original.scrollTo(0, 0); second.scrollTo(330, 250);
    const html = host.innerHTML;
    await scrollUtility.preserveScrollPosition(host, async () => { host.textContent = '조회 중'; await pause(); host.innerHTML = html; });
    return [...host.querySelectorAll('.utility-panel')].map(node => ({ left: node.scrollLeft, top: node.scrollTop }));
  });
  near(result[0].left, 0, 'first identical panel stays at origin');
  near(result[0].top, 0, 'first identical panel vertical origin');
  near(result[1].left, 330, 'second identical panel horizontal');
  near(result[1].top, 250, 'second identical panel vertical');
  checks.push({ width, flow: 'identical-panel-ordinals', result });

  await utility(page);
  result = await page.evaluate(async () => {
    const dialog = document.createElement('dialog');
    dialog.id = 'fixture-dialog'; dialog.style.cssText = 'width:250px;max-height:300px;overflow:auto';
    dialog.innerHTML = '<div style="height:1800px">가상 상세 내용</div>';
    host.append(dialog); dialog.showModal(); dialog.scrollTop = 430;
    await scrollUtility.preserveScrollPosition(dialog, async () => { dialog.textContent = '조회 중'; await pause();
      dialog.innerHTML = '<div style="height:1800px">다시 조회한 가상 상세 내용</div>'; });
    return { top: dialog.scrollTop, open: dialog.open };
  });
  near(result.top, 430, 'dialog scroll position');
  assert.equal(result.open, true);
  checks.push({ width, flow: 'dialog-body-refresh', result });

  await utility(page);
  result = await page.evaluate(async () => {
    await scrollUtility.preserveScrollPosition(host, async () => {
      const replacement = document.createElement('div'); replacement.className = 'program-body'; replacement.innerHTML = markup();
      host.replaceWith(replacement); scrollTo(0, 0); await pause();
    });
    return { y: scrollY, bodyMin: document.body.style.minHeight };
  });
  near(result.y, 0, 'detached program does not restore into new program');
  assert.equal(result.bodyMin, '25px');
  checks.push({ width, flow: 'detached-program-does-not-restore', result });

  await utility(page);
  result = await page.evaluate(async () => {
    let message;
    try { scrollUtility.preserveScrollDuring(host, () => { host.replaceChildren(); host.innerHTML = markup(); throw Error('sync-fixture-error'); }); }
    catch (error) { message = error.message; }
    await frames();
    return { message, y: scrollY, minHeight: host.style.minHeight, bodyMin: document.body.style.minHeight };
  });
  assert.equal(result.message, 'sync-fixture-error');
  near(result.y, 1200, 'sync error retains position');
  assert.equal(result.minHeight, '20px');
  assert.equal(result.bodyMin, '25px');
  checks.push({ width, flow: 'sync-error-cleans-up', result });
}

async function mountApp(page, mode) {
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture?app`);
  await page.evaluate(async mode => {
    window.frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    window.saved = []; window.queries = []; window.toasts = [];
    const members = Array.from({ length: 95 }, (_, index) => ({ employeeId: String(index + 1), id: String(index + 1),
      name: '가상 구성원 ' + (index + 1), className: String(index % 5 + 1), status: '1' }));
    const districts = [{ regionCode: 'R1', districtCode: 'D1', name: '가상 구역', label: '가상 구역' }];
    const context = { date: '2026-12-15', districts, members, targets: [], stages: [], type1Options: [], activityOptions: [],
      confirmed: false, writable: true, pendingIntake: [], pendingChanges: [], changedTargets: [] };
    const reports = members.slice(0, 50).map((member, index) => ({ id: String(index + 1), date: '2026-12-15', role: 'PARTICIPANT',
      regionCode: 'R1', districtCode: 'D1', slot: '오후', location: '가상 장소', name: member.name, findings: 0 }));
    const api = { get: async url => {
      queries.push(url); await new Promise(resolve => setTimeout(resolve, 50));
      if (url.includes('/data/context')) return structuredClone(context);
      if (url.includes('/data/confirmations')) return { date: context.date, regions: [] };
      if (url.includes('/api/auth/calendar')) return { weekStart: 0, today: '2026-12-15' };
      if (url.endsWith('/options')) return { districts, participantChecks: [], organizerChecks: [] };
      if (url.includes('/name-options')) return { source: { date: '2026-12-15', name: '가상 구성원 1', activityRows: 1, revision: 'fixture' }, members };
      if (url.includes('/page?')) return { items: structuredClone(reports), page: 1, size: 50, total: 50 };
      throw Error('UNEXPECTED_FIXTURE_READ ' + url);
    }, put: async (url, body) => {
      saved.push({ url, body }); await new Promise(resolve => setTimeout(resolve, 60)); return structuredClone(context);
    }, post: async (url, body) => {
      saved.push({ url, body }); await new Promise(resolve => setTimeout(resolve, 60));
      if (url.endsWith('/name')) { reports[0].name = '가상 구성원 2'; return { activityRows: 1 }; }
      throw Error('UNEXPECTED_FIXTURE_WRITE ' + url);
    } };
    const ctx = { container: document.querySelector('#host'), pageActions: document.querySelector('[data-page-actions]'), api,
      permissions: { read: true, write: true, export: false }, me: { admin: false, dataScope: { type: 'ALL' }, permissions: {}, menus: [] },
      toast: (...args) => toasts.push(args), initialQuery: new URLSearchParams('date=2026-12-15&regionCode=R1&districtCode=D1') };
    window.fixture = { ctx, context };
    // The same table observer used by the shell is deliberately active here.
    (await import('/assets/js/table-viewport.js')).installTableViewports(document.querySelector('#host'));
    if (mode === 'daily') {
      ctx.programId = 'dailyEvangelism'; await (await import('/assets/modules/daily-evangelism.js')).mount(ctx);
    } else {
      ctx.programId = 'afterParticipant'; await (await import('/assets/modules/after-report.js')).mount(ctx);
    }
    await frames();
  }, mode);
}

async function appCases(page, width) {
  await mountApp(page, 'daily');
  let result = await page.evaluate(async () => {
    scrollTo(0, 1250); await frames(); const before = scrollY;
    document.querySelector('.daily-activity-form').requestSubmit();
    return { before };
  });
  await page.waitForFunction(() => saved.length === 1 && document.querySelector('.daily-save-message')?.textContent.includes('저장됨'));
  await page.evaluate(() => frames());
  result.after = await page.evaluate(() => scrollY);
  near(result.after, result.before, 'daily activity save');
  assert.equal(await page.evaluate(() => saved[0].body.activities.length), 95);
  checks.push({ width, flow: 'daily-activity-save-actual-module', result });
  result = await page.evaluate(async () => {
    scrollTo(0, 1100); await frames(); const before = scrollY;
    const queryCount = queries.length;
    document.querySelector('.daily-report-scope').requestSubmit();
    return { before, queryCount };
  });
  await page.waitForFunction(count => queries.length >= count + 2 && document.querySelector('.daily-report-view').getAttribute('aria-busy') === 'false', result.queryCount);
  await page.evaluate(() => frames());
  result.after = await page.evaluate(() => scrollY);
  near(result.after, result.before, 'daily requery');
  checks.push({ width, flow: 'daily-requery-actual-module', result });

  await mountApp(page, 'after');
  result = await page.evaluate(async () => {
    scrollTo(0, 1000); await frames(); const before = scrollY, queryCount = queries.length;
    document.querySelector('.after-report-filters').requestSubmit();
    return { before, queryCount };
  });
  await page.waitForFunction(count => queries.length > count && !document.querySelector('.after-report-list').hasAttribute('aria-busy'), result.queryCount);
  await page.evaluate(() => frames());
  result.after = await page.evaluate(() => scrollY);
  near(result.after, result.before, 'after report requery');
  checks.push({ width, flow: 'after-report-requery-actual-module', result });

  const correction = page.getByRole('button', { name: '이름 수정', exact: true }).nth(10);
  await correction.scrollIntoViewIfNeeded();
  const beforeCorrection = await page.evaluate(() => ({ y: scrollY,
    panels: [...document.querySelectorAll('.after-report-list .table-wrap')].map(node => ({ top: node.scrollTop, left: node.scrollLeft })) }));
  await correction.click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name="memberId"]').selectOption('2');
  await dialog.getByRole('button', { name: '반영하기', exact: true }).click();
  await page.waitForFunction(() => saved.length === 1 && !document.querySelector('dialog[open]'));
  await page.waitForFunction(() => !document.querySelector('.after-report-list').hasAttribute('aria-busy'));
  await page.evaluate(() => frames());
  assert.equal(await page.evaluate(() => saved[0].body.memberId), '2');
  assert((await page.locator('.after-report-list').innerText()).includes('가상 구성원 2'));
  const afterCorrection = await page.evaluate(() => ({ y: scrollY,
    panels: [...document.querySelectorAll('.after-report-list .table-wrap')].map(node => ({ top: node.scrollTop, left: node.scrollLeft })) }));
  near(afterCorrection.y, beforeCorrection.y, 'after report correction document');
  afterCorrection.panels.forEach((panel, index) => {
    near(panel.top, beforeCorrection.panels[index].top, 'after report correction panel vertical');
    near(panel.left, beforeCorrection.panels[index].left, 'after report correction panel horizontal');
  });
  checks.push({ width, flow: 'after-report-name-save-requery-actual-module', result: { saves: 1, selectedMemberId: '2', before: beforeCorrection, after: afterCorrection } });
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
  try {
    for (const width of [320, 390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on('pageerror', error => errors.push({ width, message: error.message }));
      if (process.env.SCROLL_TEST_GROUP !== 'apps') await utilityCases(page, width);
      await appCases(page, width);
      await page.close();
    }
    assert.deepEqual(errors, []);
    const result = { passed: checks.length, errors, checks };
    fs.writeFileSync(path.join(output, 'browser.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ passed: checks.length, pageErrors: errors.length }));
  } catch (error) {
    fs.writeFileSync(path.join(output, 'browser-failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    throw error;
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
