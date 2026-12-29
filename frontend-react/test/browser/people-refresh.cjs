// npm run build:spring 후 node test/browser/people-refresh.cjs. 외부 요청을 차단하고 메모리에서만 저장한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring'), origin = 'https://react.test';
const people = '/api/programs/people', daily = '/api/programs/dailyEvangelism';
const scope = { date: '2026-12-23', regionCode: 'R1', districtCode: 'D1' };
async function run(browser, width) {
  const page = await browser.newPage({ viewport:{width,height:840}, isMobile:width < 700, hasTouch:width < 700, locale:'ko-KR' });
  page.setDefaultTimeout(9000);
  let version = 1, place = '가상이전장소', reads = 0, pages = 0, dailyReads = 0, failRead = false, delayList = false, release, started;
  const waiting = new Promise(done => { started = done; });
  const errors = [], revisions = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, reply = json => route.fulfill({json});
    if (url.origin !== origin) { errors.push(url.origin); return route.abort(); }
    if (p === '/api/auth/me') return reply(me);
    if (p === '/api/auth/csrf') return reply({ headerName:'X-CSRF-TOKEN', token:'fixture' });
    if (p === people + '/target-editor/items/1' && req.method() === 'PUT') {
      if (req.headers()['x-csrf-token'] !== 'fixture') errors.push('csrf');
      const body = req.postDataJSON();
      revisions.push(body.revision);
      if (body.revision !== String(version)) return route.fulfill({status:409,json:{message:'버전 불일치'}});
      place = body.place;
      version++;
      return reply({id:'1'});
    }
    if (req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === people + '/page') {
      pages++;
      const data = respond(p,url.searchParams,{});
      data.items[0].place = place;
      if (delayList) { delayList = false; await new Promise(done => { release = done; started(); }); }
      return reply(data);
    }
    if (p === daily + '/data/context') {
      dailyReads++;
      return reply({...respond(p,url.searchParams,{}), ...scope, writable:true, confirmed:false, members:[], targets:[
        {personId:'1', revision:String(version), name:'가상대상1', stageCode:'CB', stageName:'찾B', reportGroup:'KEEP', status:'ACTIVE', introducer:place}
      ]});
    }
    if (p === people + '/target-editor/items/1' || p === daily + '/target-editor/items/1') {
      reads++;
      if (failRead) { failRead = false; return route.fulfill({status:409,json:{message:'가상 조회 실패'}}); }
      return reply({...respond(p,url.searchParams,{}), revision:String(version), place});
    }
    if (p.startsWith('/api/')) return reply(respond(p,url.searchParams,{}) ?? {});
    const file = path.join(dist,p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({path:file}) : route.fulfill({status:404});
  });
  const btn = (root,name) => root.getByRole('button',{name,exact:true}).first();
  const dialog = page.getByRole('dialog'), field = dialog.locator('input[name=place]');
  const nav = id => page.evaluate(program => document.querySelector('#nav [data-program-id="'+program+'"]').click(), id);
  const listResponse = () => page.waitForResponse(r => new URL(r.url()).pathname === people + '/page');
  const search = async q => {
    await page.locator('input[placeholder="대상자·인도자·교사 이름"]').fill(q);
    await Promise.all([listResponse(),btn(page,'조회').click()]);
  };
  const checkDetail = async () => {
    await btn(page,'가상대상1').click();
    await dialog.getByText(place,{exact:true}).waitFor();
  };
  await page.goto(origin + '/#/dailyEvangelism?' + new URLSearchParams({...scope,tab:'targets'}));
  await page.getByText('인도자 ' + place,{exact:true}).waitFor();
  await nav('people');
  await search('가상');
  await btn(page,'수정').click();
  await field.fill('가상변경장소');
  delayList = true;
  await btn(dialog,'저장').click();
  await dialog.waitFor({state:'hidden'});
  await page.locator('.record-list [inert][aria-busy=true]').waitFor();
  await waiting;
  const updated = listResponse();
  release();
  await updated;
  await search('가상');
  await checkDetail();
  await btn(dialog,'대상자 수정').click();
  await field.waitFor();
  assert.equal(await field.inputValue(),place);
  assert.equal(reads,2);
  await field.fill('가상두번째장소');
  await Promise.all([listResponse(),btn(dialog,'저장').click()]);
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(revisions,['1','2']);
  await search('');
  await checkDetail();
  await btn(dialog,'대상자 상세 닫기').click();
  failRead = true;
  await btn(page,'수정').click();
  await dialog.getByText('가상 조회 실패').waitFor();
  assert.equal(await field.count(),0);
  await btn(dialog,'다시 조회').click();
  await field.waitFor();
  assert.equal(await field.inputValue(),place);
  await btn(dialog,'취소').click();
  const before = dailyReads;
  await nav('dailyEvangelism');
  await page.getByText('인도자 ' + place,{exact:true}).waitFor();
  assert.equal(dailyReads,before+1);
  await btn(page,'정보 수정').click();
  await field.waitFor();
  assert.equal(await field.inputValue(),place);
  await btn(dialog,'취소').click();
  place = '가상다른사용자수정';
  version++;
  await btn(page,'정보 수정').click();
  await field.waitFor();
  assert.equal(await field.inputValue(),place);
  assert.deepEqual(errors,[]);
  console.log(width,{pages,reads,revisions,dailyReads},'연속 수정, 재조회, 실패 후 재시도, 검색 조건 복원, 일보 탭 갱신 통과');
  await page.close();
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try { await Promise.all([390,1366].map(width=>run(browser,width))); }
  finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
