// npm run build:spring 후 node test/browser/stage-correction.cjs. 모든 요청은 가상 자료로만 처리한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test', data = '/api/programs/dailyEvangelism/data';
const scope = { date: '2026-12-23', regionCode: 'R1', districtCode: 'D1' };

async function run(browser, width, height) {
  const mobile = width < 800, errors = [], writes = [];
  const page = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', isMobile: mobile, hasTouch: mobile });
  page.setDefaultTimeout(9000);
  page.on('pageerror', e => errors.push(e.message));
  const targets = ['임시', '반영', '복합', '유지', '신규'].map((name,i) => ({
    personId: String(i === 4 ? -1 : i+1), revision: 'v'+i, name: '가상'+name, findDate: '2026-12-01', introducer:'가상인도자',
    stageCode: i === 4 ? 'CB' : 'HA', stageName: i === 4 ? '찾B' : '합A', reportGroup: i === 3 ? 'KEEP' : 'NEW', status: 'ACTIVE',
  }));
  const stageCorrections = {
    '1': {source:'DRAFT',canMove:true,previousStage:'합B'}, '2': {source:'STAGE',canMove:true,previousStage:'합B'},
    '3': {source:'DRAFT',canMove:false,previousStage:'합B'}
  };
  let writable = true, fail = true;
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== origin) { errors.push(url.origin); return route.abort(); }
    if (req.method() === 'POST' && p.endsWith('/stage-correction')) {
      if (req.headers()['x-csrf-token'] !== 'fixture') errors.push('csrf');
      if (fail) { fail=false; return route.fulfill({status:409,json:{message:'가상 정정 충돌'}}); }
      writes.push({url:p,body:req.postDataJSON()});
      return route.fulfill({status:200,body:''});
    }
    if (req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({json:me});
    if (p === '/api/auth/csrf') return route.fulfill({json:{headerName:'X-CSRF-TOKEN',token:'fixture'}});
    if (p === data + '/context') return route.fulfill({ json: { ...respond(p,url.searchParams,{}), ...scope, members:[],
      writable, confirmed:false, pendingChanges:['1','3','-1'], changedTargets:['1','2','3'], targets, stageCorrections,
      stages:[{code:'CB',name:'찾B'},{code:'HB',name:'합B'},{code:'HA',name:'합A'}] } });
    if (p.startsWith('/api/')) return route.fulfill({ json:respond(p,url.searchParams,{}) ?? {} });
    const file = path.join(dist,p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path:file }) : route.fulfill({ status:404 });
  });
  const row = name => page.locator('.daily-report-list > li').filter({hasText:'가상'+name});
  const button = (root,name) => root.getByRole('button',{name,exact:true});
  const dialog = page.getByRole('dialog');
  await page.goto(origin + '/#/dailyEvangelism?' + new URLSearchParams({...scope,tab:'targets'}));
  await row('임시').waitFor();
  assert.equal(await button(page,'날짜 변경').count(),2);
  assert.equal(await button(page,'되돌리기').count(),3);
  assert.equal(await button(row('복합'),'날짜 변경').count(),0);
  assert.equal(await button(row('신규'),'되돌리기').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await button(row('유지'),'단계 변경').click();
  await dialog.getByText(scope.date+' 일보',{exact:true}).waitFor();
  await button(dialog,'취소').click();
  await button(row('임시'),'날짜 변경').click();
  await dialog.getByText(/합B → 합A/).waitFor();
  assert.equal(await dialog.locator('input:visible').first().inputValue(),'2026-12-22');
  const box=await dialog.boundingBox();
  assert(box.width<=441);
  assert(box.x>=0 && box.y>=0 && box.x+box.width<=width+1 && box.y+box.height<=height+1);
  if (process.env.STAGE_SHOTS) await page.screenshot({path:path.join(process.env.STAGE_SHOTS,'move-'+width+'.png')});
  await button(dialog,'날짜 변경').click();
  await dialog.getByText('가상 정정 충돌').waitFor();
  await button(dialog,'날짜 변경').click();
  await dialog.waitFor({state:'hidden'});
  await button(row('반영'),'되돌리기').click();
  await dialog.getByText(/상신 이력 한 건을 삭제하고 합B/).waitFor();
  await button(dialog,'되돌리기').click();
  await dialog.waitFor({state:'hidden'});
  await button(row('복합'),'되돌리기').click();
  await dialog.getByText(/임시 저장한 변경을 모두 취소/).waitFor();
  await button(dialog,'취소').click();
  assert.deepEqual(writes,[
    {url:data+'/targets/1/stage-correction',body:{...scope,revision:'v0',source:'DRAFT',action:'MOVE',newDate:'2026-12-22'}},
    {url:data+'/targets/2/stage-correction',body:{...scope,revision:'v1',source:'STAGE',action:'UNDO',newDate:null}}
  ]);
  writable=false;
  await page.reload();
  await row('임시').waitFor();
  assert.equal(await button(page,'날짜 변경').count(),0);
  assert.equal(await button(page,'되돌리기').count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,height,'임시 상신 날짜 이동, 이력 취소, 충돌 재시도, 취소, 읽기 전용 통과');
  await page.close();
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try { await Promise.all([[320,568],[390,844],[740,360],[1366,900]].map(([width,height])=>run(browser,width,height))); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
