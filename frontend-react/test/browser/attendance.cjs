// npm run build:spring 후 node test/browser/attendance.cjs. 외부 요청과 실제 자료 저장을 차단한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test', data = '/api/programs/dailyEvangelism/data';
const scope = { date: '2026-12-23', regionCode: 'R1', districtCode: 'D1' };

async function run(browser, width, height) {
  const mobile = width < 800, errors = [], changes = [];
  const page = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', isMobile: mobile, hasTouch: mobile,
    colorScheme: width === 390 ? 'dark' : 'light' });
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  const roster = Array.from({ length: 20 }, (_, i) => ({
    regionCode: 'R1', districtCode: i < 3 ? 'D1' : 'D2', employeeId: String(i+1),
    name: i === 3 ? '가상구성원1' : '가상구성원' + (i+1), className: '가상반', excluded: i === 2 || i === 5,
  }));
  let fail = true, admin = true;
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== origin) { errors.push(url.origin); return route.abort(); }
    if (req.method() === 'PUT' && p === data + '/attendance-exclusions') {
      assert.equal(req.headers()['x-csrf-token'], 'fixture');
      const body = req.postDataJSON();
      assert.equal(body.date, scope.date);
      if (fail) return route.fulfill({ status: 409, json: { message:'가상 저장 실패' } });
      changes.push(body.changes);
      for (const change of body.changes) {
        const row = roster.find(row => row.employeeId === change.employeeId && row.districtCode === change.districtCode && row.regionCode === change.regionCode);
        row.excluded = change.excluded;
      }
      return route.fulfill({ status: 204 });
    }
    if (req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: { ...me, admin } });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName:'X-CSRF-TOKEN',token:'fixture' } });
    if (p === data + '/attendance-exclusions') return route.fulfill({ json:roster });
    if (p === data + '/context') {
      const current = roster.filter(row => row.districtCode === scope.districtCode);
      const members = current.filter(row => !row.excluded).map(row => ({ ...row, status:4 }));
      return route.fulfill({ json: { ...respond(p,url.searchParams,{}), ...scope, members,
        excludedMemberCount: current.length - members.length, writable:true, confirmed:false, activityOptions:[], targets:[] } });
    }
    if (p.startsWith('/api/')) return route.fulfill({ json:respond(p,url.searchParams,{}) ?? {} });
    const file = path.join(dist,p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path:file }) : route.fulfill({ status:404 });
  });
  const start = origin + '/#/dailyEvangelism?' + new URLSearchParams({...scope,tab:'activities'});
  const button = name => page.getByRole('button', {name,exact:true});
  const dialog = page.getByRole('dialog', {name:'출결 제외 관리'});
  const choose = row => mobile ? row.tap() : row.click();
  const manage = button('출결 제외 관리'), save = button('제외 설정 저장');
  const list = page.locator('.daily-roster-name');
  const activities = page.getByRole('tab',{name:/구성원 활동/});
  const reports = page.getByRole('tab',{name:'일보·주간 보고'});
  const screen = async name => {
    if (process.env.ATTENDANCE_SHOTS) {
      fs.mkdirSync(process.env.ATTENDANCE_SHOTS,{recursive:true});
      await page.screenshot({path:path.join(process.env.ATTENDANCE_SHOTS,name+'-'+width+'.png')});
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    if (await dialog.isVisible()) assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth+1 && el.getBoundingClientRect().bottom <= innerHeight+1));
  };
  await page.goto(start);
  await choose(button('가상구성원2 · 1 · 적극적 활동자'));
  assert.equal(await list.count(),2);
  await screen('roster');
  assert.equal(await manage.count(),0);
  await choose(reports);
  await page.getByRole('region',{name:'출결 설정'}).getByRole('button',{name:'출결 제외 관리'}).waitFor();
  assert.equal(await manage.count(),1);
  assert.equal(await page.locator('#daily-regional-text').getByRole('button',{name:'출결 제외 관리'}).count(),0);
  await screen('report-settings');
  await choose(manage);
  await dialog.getByText('출결 제외 2명').waitFor();
  await screen('manage');
  const box = dialog.getByRole('checkbox');
  await choose(button('제외자만 보기'));
  assert.equal(await box.count(),2);
  await choose(box.first());
  await choose(button('제외자만 보기'));
  await dialog.getByLabel('구역 선택').selectOption({index:1});
  await dialog.getByRole('searchbox').fill('구성원1');
  assert.equal(await box.count(),1);
  await choose(box.first());
  await choose(save);
  await dialog.getByRole('alert').waitFor();
  assert.ok(await box.first().isChecked());
  fail = false;
  await choose(save);
  await dialog.waitFor({state:'hidden'});
  await choose(activities);
  await list.filter({hasText:'가상구성원3'}).waitFor();
  assert.deepEqual(changes[0], ['1','3'].map(employeeId=>({regionCode:'R1',districtCode:'D1',employeeId,excluded:employeeId==='1'})));
  assert.equal(await list.filter({hasText:'가상구성원1'}).count(),0);
  assert.equal(await button('가상구성원2 · 1 · 적극적 활동자').getAttribute('aria-pressed'),'true');
  assert.equal(await manage.count(),0);
  await choose(reports);
  await choose(manage);
  await choose(button('제외자만 보기'));
  assert.equal(await box.count(),2);
  await dialog.getByText('가상구성원1',{exact:true}).waitFor();
  await choose(button('닫기'));
  await choose(activities);
  admin = false;
  await page.reload();
  await list.first().waitFor();
  assert.equal(await manage.count(),0);
  await choose(page.getByRole('tab',{name:'일일 보고'}));
  await page.locator('#daily-report-content').waitFor();
  assert.equal(await manage.count(),0);
  assert.equal(await page.getByRole('region',{name:'출결 설정'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,height,'출결 제외·해제, 구역/동명이인 검색, 저장 재시도, 입력값 보존, 권한 통과');
  await page.close();
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try { await Promise.all([[320,568],[390,844],[740,360],[1366,900]].map(([width,height])=>run(browser,width,height))); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
