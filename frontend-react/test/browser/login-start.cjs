// node test/browser/login-start.cjs http://127.0.0.1:8080/
// 실제 브라우저를 종료했다가 같은 임시 프로필로 재실행한다. 로그인 정보는 입력하지 않는다.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const url = new URL(process.argv[2] || 'http://127.0.0.1:8080/');
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) || url.origin === 'https://ssamoa.com');
assert.equal(url.href, url.origin + '/');
const temp = fs.realpathSync(os.tmpdir());
const profile = fs.mkdtempSync(path.join(temp, 'smoa-entry-'));

async function open(restart) {
  const context = await chromium.launchPersistentContext(profile, {
    ...(process.env.TEST_CHANNEL ? { channel:process.env.TEST_CHANNEL } : {}),
    headless:true, viewport:{ width:390, height:844 }, locale:'ko-KR',
  });
  try {
    const page = await context.newPage();
    const failures = [], writes = [];
    page.on('pageerror', e => failures.push(e.name));
    page.on('request', req => { if (req.method() !== 'GET') writes.push(req.method()); });
    const policy = restart && page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/otp-policy', { timeout:15000 });
    const [response, check] = await Promise.all([page.goto(url.href),policy]);
    assert.equal(response.status(),200);
    const headers = response.headers();
    assert.match(headers['cache-control'],/private/);
    assert.match(headers.vary,/cookie/i);
    if (restart) {
      assert.equal(check.status(),200);
      assert.match(check.headers()['cache-control'],/no-store/);
    }
    await page.locator('#login-submit:enabled').waitFor({timeout:6000});
    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return { first:Math.round(nav.responseStart), loaded:Math.round(nav.loadEventEnd), bytes:nav.transferSize,
        files:performance.getEntriesByType('resource').filter(r=>r.name.includes('/assets/')).map(r=>r.transferSize) };
    });
    console.log(restart?'restart':'first',JSON.stringify(timing));
    if (restart) {
      assert.equal(timing.bytes,0,'첫 문서를 다시 다운로드함');
      assert.ok(timing.files.length >= 3 && timing.files.every(size => size === 0),'로그인 파일을 다시 다운로드함');
    }
    assert.deepEqual(failures,[]);
    assert.deepEqual(writes,[]);
  } finally { await context.close(); }
}
(async () => {
  try { await open(false); await open(true); }
  finally {
    if (path.dirname(profile) === temp && /^smoa-entry-[a-z0-9]+$/i.test(path.basename(profile))) {
      fs.rmSync(profile, { recursive:true, force:true, maxRetries:3 });
    }
  }
})().catch(e => { console.error(e.message); process.exitCode=1; });
