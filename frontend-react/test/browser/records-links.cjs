// npm run build:spring 후 node test/browser/records-links.cjs. 가상 응답 이외의 요청을 모두 막는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring'), origin = 'https://react.test';
(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const errors = [];
  try {
    const start = new Date('2026-12-30T04:30:00.000Z'), dates = [];
    let page, count = 0, canDaily = true, peopleWrite = false;
    async function respondToRequest(route) {
      const req = route.request(), url = new URL(req.url()), p = url.pathname, args = url.searchParams;
      if (url.origin !== origin || req.method() !== 'GET') {errors.push(req.method() + ' ' + p);return route.abort();}
      if (p.startsWith('/api/')) {
        let json = respond(p, args, {});
        if (p === '/api/auth/me') json = { ...me, permissions:{...me.permissions, people: {...me.permissions.people,write:peopleWrite},dailyEvangelism:{...me.permissions.dailyEvangelism,write:canDaily}} };
        if (p === '/api/admin/after-telegram') {
          count++;
          json = {...json, available:true, username:'fixture', name:'가상', version:'test', startUrl:'https://t.me/fixture?start='+count, expires:start.getTime()+count*600000};
        }
        if (p === '/api/programs/dailyEvangelism/data/context') json.date = '2026-12-29';
        if (p === '/api/programs/dailyEvangelism/data/confirmations') dates.push(args.get('date'));
        if (p === '/api/programs/districtDailyReport/data/report') {
          json.rows = [12, 3, 21].map((actual, index) => ({
            ...json.rows[0], regionCode:'R1', districtCode:'D'+index, districtName:(index+1)+'구역',
            day:{...json.rows[0].day, findB:{actual}},
          }));
        }
        if (json === undefined) {errors.push('unknown ' + p);return route.abort();}
        return route.fulfill({json});
      }
      return route.fulfill({path:path.join(dist,p.startsWith('/assets/') ? p : 'index.html')});
    }
    async function open(program) {
      if (page) await page.close();
      page = await browser.newPage({ viewport: { width:1366, height:850 }, locale:'ko-KR', timezoneId:'Asia/Seoul' });
      page.setDefaultTimeout(15000);
      page.on('pageerror', e => errors.push(e.message));
      await page.clock.install({ time:start });
      await page.route('**/*', respondToRequest);
      await page.goto(origin + '/#/' + program);
    }
    await open('people');
    const link = name => page.getByRole('link', {name, exact:true});
    const button = name => page.getByRole('button', {name, exact:true});
    const list = link('전도일보에서 대상자 관리'), detail = link('전도일보에서 이 대상자 관리');
    await list.waitFor();
    async function checkDailyLink(anchor, params) {
      assert.equal(await anchor.getAttribute('href'), '/');
      await anchor.click();
      await page.locator('#main [data-program-id="dailyEvangelism"]').waitFor();
      assert.equal(page.url(), origin + '/');
      const search = await page.evaluate(() => history.state.masked.search);
      assert.deepEqual(Object.fromEntries(new URLSearchParams(search)), params);
      await page.goBack();
      await list.waitFor();
      assert.equal(page.url(), origin + '/');
    }
    await checkDailyLink(list, {tab:'targets'});
    assert.equal(await button('대상자 등록').count(),0);
    await button('가상대상1').first().click();
    await detail.waitFor();
    assert.equal(await button('대상자 수정').count(),0);
    await checkDailyLink(detail, {tab:'targets',regionCode:'R1',districtCode:'D1',targetId:'1'});
    console.log('PASS people=read daily=write, both routes + no direct editing');
    canDaily = false; peopleWrite = true;
    await page.reload();
    await button('대상자 등록').waitFor();
    assert.equal(await list.count(),0);
    await button('가상대상1').first().click();
    await button('대상자 수정').waitFor();
    assert.equal(await detail.count(),0);
    console.log('PASS people=write daily=read, direct editing + no route');
    await open('telegramSettings');
    const bot = link('텔레그램 연동하기');
    await bot.waitFor();
    assert.equal(await page.locator('#main .program-page').getAttribute('data-program-id'), 'settings');
    assert.equal(await page.getByRole('tab', { name:'텔레그램 연동', exact:true }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#sidebar [data-program-id="telegramSettings"]').count(), 0);
    assert.equal(page.url(), origin + '/');
    assert.equal(await bot.getAttribute('href'),'https://t.me/fixture?start=1');
    await page.clock.fastForward(603000);
    await page.locator('a[href="https://t.me/fixture?start=2"]').waitFor();
    assert.equal(count,2);
    console.log('PASS Telegram expiry, refresh via GET, no external calls');
    // 이전 두 링크가 열었던 전도일보 요청과 이번 직접 진입을 구분한다.
    dates.length = 0;
    await open('dailyEvangelism');
    await page.locator('.daily-confirm-controls').waitFor({ state:'attached' });
    assert.deepEqual(dates, ['2026-12-29']);
    console.log('PASS daily confirmation date follows server context');
    await open('districtDailyReport');
    await page.locator('.district-tables-disclosure > summary').click();
    assert.equal(await page.locator('.district-table-sheet thead button').count(), 30);
    const table = page.locator('#district-table-day');
    const sort = table.getByRole('button', { name:'찾B 정렬', exact:true });
    const total = await table.locator('tfoot').innerText();
    for (const order of [['3','12','21'], ['21','12','3'], ['12','3','21']]) {
      await sort.click();
      assert.deepEqual(await table.locator('tbody td:first-of-type strong').allTextContents(), order);
      assert.equal(await table.locator('tfoot').innerText(), total);
    }
    console.log('PASS district stats, 30 columns, ascending/descending/reset + stable totals');
    assert.deepEqual(errors,[]);
  } catch(e) {console.error(e.message, errors); process.exitCode=1;} finally {await browser.close();}
})();
