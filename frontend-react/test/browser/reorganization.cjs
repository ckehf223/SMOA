// Run after build:spring. All network traffic is answered by the synthetic fixture below.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { me, respond } = require('./fixtures.cjs');
const origin = 'https://react.test';
const dist = path.resolve(__dirname, '../../dist-spring');
const before = '2027-01-03', after = '2027-01-04';
const key = n => JSON.stringify(['R1', 'D' + n]);
const options = date => Array.from({ length: 10 }, (_, i) => i + 1)
  .filter(n => date < after || n !== 8)
  .map((n, i) => ({ regionCode: 'R1', regionName: '가상지역', districtCode: 'D' + n, name: (i + 1) + '구역' }));

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 870 }, locale: 'ko-KR' });
  const errors = [], reads = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    if (u.origin !== origin || req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: me });
    if (!p.startsWith('/api/')) return route.fulfill({ path: path.join(dist, p.startsWith('/assets/') ? p : 'index.html') });
    const json = respond(p, u.searchParams, {}) ?? {};
    if (p.endsWith('/dailyEvangelism/data/context')) {
      const date = u.searchParams.get('date'), district = u.searchParams.get('districtCode') || '';
      reads.push([date, district]);
      if (date === after && district === 'D8')
        return route.fulfill({ status: 403, json: { code: 'OUT_OF_SCOPE', message: '종료 구역' } });
      Object.assign(json, { date, districts: options(date), members: [], targets: [], confirmed: false, writable: true });
    }
    return route.fulfill({ json });
  });
  try {
    await page.goto(origin + '/#/dailyEvangelism?date=' + before + '&regionCode=R1&districtCode=D8');
    const select = page.locator('.daily-district-field select');
    const date = page.getByLabel('일보 일자', { exact: true });
    const loaded = size => page.waitForFunction(n => {
      const s = document.querySelector('.daily-district-field select');
      return s && !s.disabled && s.options.length === n + 1;
    }, size);
    await loaded(10);
    assert.equal(await select.inputValue(), key(8));
    await date.fill(after);
    await loaded(9);
    assert.equal(await date.inputValue(), after);
    assert.equal(await select.inputValue(), '');
    assert.equal(await select.locator('option').nth(8).getAttribute('value'), key(9));
    assert.equal(await select.locator('option').nth(9).getAttribute('value'), key(10));
    await select.selectOption(key(9));
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/context?') && r.url().includes('districtCode=D9')),
      page.getByRole('button', { name: '조회', exact: true }).first().click(),
    ]);
    await loaded(9);
    await date.fill(before);
    await loaded(10);
    assert.equal(await select.inputValue(), key(9));
    assert.match(await select.locator('option:checked').textContent(), /9구역/);
    assert.deepEqual(reads.slice(-4), [[after, 'D8'], [after, ''], [after, 'D9'], [before, 'D9']]);
    assert.deepEqual(errors, []);
    console.log('PASS', width, '10 → 9 → 10', reads);
  } finally { await page.close(); }
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try { for (const width of [1366, 390]) await check(browser, width); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
