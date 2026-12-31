// Run after build:spring. Every request, including both POSTs, is intercepted locally.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { me, respond } = require('./fixtures.cjs');
const origin = 'https://react.test', dist = path.resolve(__dirname,'../../dist-spring');
const url = '/api/programs/organization/data/reorganization';
const areas = Array.from({ length:10 }, (_,i) => ({code:'D'+(i+1), name:(i+1)+'구역', unmatched:0}));
const members = [...areas.map((a,i) => ({id:String(i+1), name:'예시'+(i+1), district:a.code, title:'L', classCode:'A', targets:12})),
  {id:'11', name:'가상인원', district:'D8', title:'M', classCode:'B', targets:2}];
const data = {areas,members,classes:{A:'1반',B:'2반'},titles:{L:'구역장',M:'구역원'},revision:'test',history:[
  {day:'2024-03-01',region:'R1',renames:[{district:'D1',before:'첫구역',after:'1구역',retired:false}],movements:[]}
],blockers:[]};
async function check(browser,width) {
  const page = await browser.newPage({viewport:{width,height:875},locale:'ko-KR'});
  const errors = [], previews = [], applies = [];
  let day, restricted = false;
  page.setDefaultTimeout(5500);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    const answer = json => route.fulfill({json});
    if (u.origin !== origin) {errors.push(p); return route.abort();}
    if (p === url + '/preview' && req.method() === 'POST') {
      const plan = req.postDataJSON();
      previews.push(plan);
      if (previews.length === 1) return route.fulfill({status:409,json:{code:'REORGANIZATION_CHANGED',message:'명부가 변경되었습니다.'}});
      const renames = plan.areas.filter((a,i) => a.retired || a.name !== areas[i].name)
        .map(a => ({district:a.code, before:areas.find(b => b.code === a.code).name, after:a.name, retired:a.retired}));
      const movements = plan.members.filter(m => m.id === '8' || m.id === '11')
        .map(m => ({id:m.id,source:'D8',destination:m.district,oldClass:members[m.id-1].classCode,oldTitle:members[m.id-1].title,newClass:m.classCode,newTitle:m.title}));
      return answer({ticket:'ok',checked:{entry:{renames,movements,day,region:'R1'},warnings:['권한을 확인하세요.'],
        totals:plan.areas.filter(a => !a.retired).map(a => ({...a,members:a.code === 'D10' ? 3 : 1}))}});
    }
    if (p === url + '/apply' && req.method() === 'POST') { applies.push(req.postDataJSON()); return answer({}); }
    if (req.method() !== 'GET') {errors.push(p);return route.abort();}
    if (p === '/api/auth/me') return answer(me);
    if (!p.startsWith('/api/')) return route.fulfill({path:path.join(dist,p.startsWith('/assets/') ? p : 'index.html')});
    if (p === url) {day = u.searchParams.get('day'); return answer({...data,region:u.searchParams.get('region'),day});}
    const json = respond(p,u.searchParams,{}) || {};
    if (p.endsWith('/organization/data/list')) json.canReorganize = !restricted;
    return answer(json);
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const field = name => page.getByLabel(name,{exact:true});
  const screenshot = stage => process.env.ORG_SCREENSHOTS && page.screenshot({path:path.resolve(__dirname,'../../../backend/build/reorg/'+stage+width+'.png')});
  try {
    await page.goto(origin+'/#/organization');
    await button('조직개편 관리').click();
    await button('명부 불러오기').click();
    await page.locator('.org-history > summary').click();
    await page.locator('.org-history details > summary').click();
    assert.match(await page.locator('.org-history .org-changes').innerText(),/첫구역/);
    await page.locator('.org-history > summary').click();
    await screenshot('start');
    await field('8구역 종료').check();
    await field('9구역 개편 후 구역명').fill('8구역');
    await field('10구역 개편 후 구역명').fill('8구역');
    await page.getByText(/이름이 중복됩니다/).waitFor();
    await field('10구역 개편 후 구역명').fill('9구역');
    assert(await button('개편안 검증').isDisabled());
    await screenshot('compare');
    await button('미배정 2명 보기').click();
    await page.getByLabel('조회 인원 전체 선택').check();
    await field('일괄 이동 구역').selectOption('D10');
    await button('선택 2명 이동').click();
    assert(await button('개편안 검증').isDisabled());
    await page.getByLabel('배치 상태').selectOption('changed');
    await field('예시8 직책').selectOption('M');
    await field('예시8 반').selectOption('B');
    await screenshot('members');
    assert.equal(await page.locator('.org-plan').evaluate(el => el.scrollWidth > el.clientWidth + 1),false);
    await button('개편안 검증').click();
    await page.locator('.org-work .notice.error').waitFor();
    assert.equal(applies.length,0);
    await button('개편안 검증').click();
    await button('돌아가서 수정').click();
    assert.equal(applies.length,0);
    await button('개편안 검증').click();
    await page.locator('dialog.org-review').waitFor();
    await page.waitForTimeout(300);
    await screenshot('preview');
    const confirm = button('개편 예약 확정');
    assert(await confirm.isDisabled());
    await page.locator('dialog.org-review input').fill(day);
    assert(await confirm.isDisabled());
    await page.locator('dialog.org-review input').fill(day+' 개편');
    assert.equal(applies.length,0);
    await confirm.click();
    await button('명부 확인').waitFor();
    assert.equal(applies.length,1);
    assert.deepEqual(applies[0],{plan:previews.at(-1),ticket:'ok',confirmation:day+' 개편'});
    const {areas:changed,members:list} = applies[0].plan;
    assert.equal(list.length,11);
    assert.deepEqual(list[7],{id:'8',district:'D10',classCode:'B',title:'M'});
    assert.equal(list[8].district,'D9');
    assert.equal(list[10].district,'D10');
    assert.equal(changed[7].retired,true);
    assert.equal(changed[8].name,'8구역');
    assert.equal(changed[9].name,'9구역');
    restricted = true;
    await page.reload();
    await page.locator('.directory-tree').first().waitFor({state:'attached'});
    assert.equal(await button('조직개편 관리').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS',width,'rename, retire, bulk, role, stale, preview, confirmation, permission');
  } catch (err) {
    console.error(errors, (await page.locator('body').innerText()).slice(-650)); await screenshot('error'); throw err;
  } finally { await page.close(); }
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try { for (const width of [1366,390]) await check(browser,width); }
  finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
