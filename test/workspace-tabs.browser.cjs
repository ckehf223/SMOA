// node test/workspace-tabs.browser.cjs with PLAYWRIGHT_MODULE set when needed.
// Only synthetic responses and project assets are reachable from this browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const origin = 'http://smoa.test';
const menus = [
  ['dashboard','대시보드','analytics'], ['callingSheet','콜링시트','callingSheet'],
  ['regionalActivity','지역활동기록','records'], ['memberData','개인별 데이터 현황','analytics'],
  ['callingSheetNotion','콜링시트(노션)','callingSheetNotion'], ['callingAssign','콜링 배분 관리','callingAssign'],
  ['dailyEvangelism','전도일보','dailyEvangelism'],
].map(([programId,name,module]) => ({ programId, name, module, group:'업무', page:'/pages/' + programId + '.html' }));
const me = {
  menus, accountId:'example', displayName:'테스트', pkg:{ name:'가상' }, packageActive:true,
  permissions:Object.fromEntries(menus.map(m => [m.programId,{ access:true, read:true, write:false, export:false }])),
  dataScope:{ type:'ALL', districts:[] },
};
const districts = [{regionCode:'R',districtCode:'D',districtName:'테스트구역',name:'테스트구역'}];
const options = { today:'2026-12-24',districts,fields:[],defaultRounds:[{code:'1',label:'1차'}],
  sortKeys:['foundDate','targetName'],resultCodes:['연결','부재'],canWrite:false,canExport:false };

// Two pages intentionally use the same button IDs and field names. Expose late work
// so tests can invoke a stale callback even after its originating DOM has gone away.
const mockModule = `
  import {h,table} from '../js/ui.js';
  export async function mount(ctx) {
    const id = ctx.programId;
    const field = h('input',{id:'query',type:'search'});
    ctx.viewState.bind('search',{field});
    const status = h('span',{id:'status'});
    const write = async () => {
      try {
        await ctx.api.put('/api/example/'+id, {q:field.value});
        status.textContent='저장됨';
      } catch (err) { status.textContent=err.name; }
    };
    if (id==='dashboard') window.oldCallback = async () => {
      await write();ctx.toast('stale');ctx.navigate('dashboard');ctx.viewState.set('search',{field:'late'});
    };
    const pending = h('input',{type:'checkbox',id:'pending'});
    ctx.setLeaveGuard(()=>!pending.checked);
    ctx.container.append(field,pending,h('button',{id:'save',type:'button',text:'저장',onclick:write}),status);
    await ctx.api.get('/api/example/'+id);
    ctx.container.append(table([{label:'번호',key:'n'}],Array.from({length:101},(_,i)=>({n:String(i+1)}))));
  }`;
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function run(browser, width) {
  const mobile = width < 760;
  const page = await browser.newPage({viewport:{width,height:width === 320 ? 620 : 812},isMobile:mobile,hasTouch:mobile});
  const calls = [], errors = [];
  let slow = false, blockSave, allowed = menus, revision = '';
  page.setDefaultTimeout(5500);
  page.on('pageerror',e => errors.push(e.message));
  await page.route('**/*',async route => {
    const u = new URL(route.request().url()), p = u.pathname, q = u.searchParams;
    const method = route.request().method();
    if (u.origin !== origin) { errors.push('unexpected origin'); return route.abort(); }
    if (p.startsWith('/api/')) {
      calls.push({method,p,q:Object.fromEntries(q)});
      let json;
      if (method !== 'GET') {
        if (method !== 'PUT' || !p.startsWith('/api/example/')) { errors.push(method + ' ' + p); return route.abort(); }
        if (blockSave) await blockSave.promise;
        json = {};
      } else if (p === '/api/auth/me') json = {...me,menus:allowed};
      else if (p === '/api/auth/csrf') json = {headerName:'X-Fixture',token:'fixture'};
      else if (p === '/api/auth/calendar') json = {weekStart:6};
      else if (p.startsWith('/api/example/')) json = {};
      else if (p.endsWith('/options')) json = options;
      else if (p.endsWith('/notion/views')) json = {revision:'fixture',writable:false,views:[]};
      else if (p.endsWith('/assignments/defaults')) json = {configured:true,members:[]};
      else if (p.endsWith('/data/context')) json = {
        date:q.get('date'),districts,members:[],stages:[{code:'A',name:'테스트 단계'}],
        targets:[],activityOptions:[],confirmed:false,writable:false
      };
      else if (p.endsWith('/data/confirmations')) json = {regions:[]};
      else if (p.endsWith('/data/holds')) json = {items:[]};
      else if (p.endsWith('/worksheet')) {
        if (slow) await delay(400);
        const n = Number(q.get('page')), size = Number(q.get('size'));
        json = {total:185,size,page:n,items:Array.from({length:size},(_,i) => {
          const id = (n-1)*size+i+1;
          return {id:String(id),targetName:'가상 '+id+revision,foundDate:options.today,callStatus:'NEW',rounds:[],...districts[0]};
        })};
      } else if (p.endsWith('/data/list')) json = {today:options.today,month:q.get('month'),districts,items:[]};
      else { errors.push('missing '+p);return route.fulfill({status:404}); }
      return route.fulfill({json});
    }
    if (p === '/assets/modules/analytics.js') return route.fulfill({contentType:'text/javascript',body:mockModule});
    const file = p === '/' ? 'frontend/index.html' : p.startsWith('/assets/design/')
      ? 'public/assets/' + path.basename(p) : 'frontend' + p;
    const full = path.resolve(root,file);
    if (!full.startsWith(root + path.sep) || !fs.existsSync(full)) {
      errors.push('missing '+p);
      return route.fulfill({status:404});
    }
    return route.fulfill({path:full});
  });

  const frames = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))));
  const ready = async id => {
    await page.waitForSelector('#main:not([aria-busy]) .program-page[data-program-id="'+id+'"]');
    await frames();
    assert.equal(await page.locator('.program-page').count(),1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  };
  const menu = async id => {
    if (mobile) await page.locator('#nav-toggle').click();
    await page.locator('#nav [data-program-id="'+id+'"]').click();
    await ready(id);
  };
  const tab = id => page.locator('.workspace-tab[data-tab-id="'+id+'"] .workspace-open');
  const close = id => page.locator('.workspace-tab[data-tab-id="'+id+'"] .workspace-close').click();
  const current = () => page.locator('#main .table-view-pagination [aria-current=page]').first().innerText();
  const snap = () => page.evaluate(() => {
    const grid = document.querySelector('.calling-sheet-scroll');
    return {page:document.querySelector('.calling-sheet-results nav [aria-current]')?.innerText,
      term:document.querySelector('input[placeholder="대상자 이름"]')?.value,
      y:scrollY,xGrid:grid?.scrollLeft,yGrid:grid?.scrollTop};
  });
  const writes = () => calls.filter(c => c.method !== 'GET').map(c => c.p);
  const businessReads = () => calls.filter(c => c.method === 'GET' && !c.p.startsWith('/api/auth/'));
  const worksheetCalls = () => calls.filter(c=>c.p.endsWith('/worksheet'));
  const refresh = page.locator('#main .calling-sheet-refresh');
  try {
    await page.goto(origin);
    await ready('dashboard');
    assert.equal(await page.locator('#workspace-tabs').isVisible(),false);
    await page.fill('#query','대시보드');
    await page.locator('.grid-sort-button').click();
    await page.locator('.grid-sort-button').click();
    await page.locator('nav [aria-label="2페이지"]').click();
    await frames();
    assert.equal(await current(),'2');
    await menu('callingSheet');
    const search = page.getByPlaceholder('대상자 이름',{exact:true});
    if (!await search.isVisible()) await page.getByRole('button',{name:'조회 조건 열기'}).click();
    await search.fill('가상');
    await search.press('Enter');
    await page.waitForSelector('.calling-sheet-results');
    await frames();
    await page.locator('.calling-sheet-results [aria-label="3페이지"]').click();
    await page.waitForSelector('.calling-sheet-results [aria-current][aria-label="3페이지"]');
    await frames();
    await page.evaluate(() => { scrollTo(0,360);document.querySelector('.calling-sheet-scroll')?.scrollTo(230,240); });
    await frames();
    const before = await snap();
    assert.ok(before.y > 0 && before.page === '3' && before.term === '가상');
    if (!mobile) assert.ok(before.xGrid > 0 && before.yGrid > 0);
    await menu('regionalActivity');
    const month = () => page.locator('#regional-month').inputValue();
    const original = await month();
    await page.locator('[data-regional-control="previous-month"]').click();
    await page.waitForFunction(orig=>document.getElementById('regional-month').value !== orig,original);
    const past = await month();
    const completed = businessReads().length;
    await menu('callingSheet');
    assert.deepEqual(await snap(),before);
    assert.equal(await page.locator('.workspace-tab').count(),3);
    await tab('regionalActivity').click();
    await ready('regionalActivity');
    assert.equal(await month(),past);
    await page.goBack();
    await ready('callingSheet');
    assert.deepEqual(await snap(),before);
    assert.equal(businessReads().length,completed,'메뉴·탭·뒤로가기는 기존 결과를 그대로 표시');
    await page.reload();
    await ready('callingSheet');
    assert.deepEqual(await snap(),before);
    const count = calls.length;
    await close('regionalActivity');
    assert.equal(calls.length,count);
    assert.deepEqual(await snap(),before);
    await menu('regionalActivity');
    assert.equal(await month(),original);
    await close('regionalActivity');
    await ready('callingSheet');
    assert.deepEqual(await snap(),before);
    await menu('dashboard');
    assert.equal(await page.inputValue('#query'),'대시보드');
    assert.equal(await current(),'2');
    assert.equal(await page.locator('th[aria-sort]').first().getAttribute('aria-sort'),'descending');
    await menu('memberData');
    assert.equal(await page.inputValue('#query'),'');
    await page.fill('#query','개인별');
    await page.evaluate(()=>window.oldCallback());
    await ready('memberData');
    assert.deepEqual(writes(),[]);
    assert.equal(await page.locator('#toast').innerText(),'');
    await page.check('#pending');
    await page.locator('.workspace-close-all').click();
    await ready('memberData');
    assert.equal(await page.locator('.workspace-tab').count(),3);
    await page.uncheck('#pending');
    blockSave = Promise.withResolvers();
    const sent = page.waitForRequest(r=>r.method()==='PUT');
    await page.locator('#save').click();
    await sent;
    await tab('dashboard').click();
    await ready('memberData');
    blockSave.resolve();
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='저장됨');
    assert.deepEqual(writes(),['/api/example/memberData']);
    const loaded = businessReads().length;
    await tab('callingSheet').click();
    await ready('callingSheet');
    assert.equal(businessReads().length,loaded);
    slow = true;
    const pending = page.waitForRequest(r=>r.url().includes('/worksheet?'));
    await refresh.click();
    await pending;
    assert.equal(await refresh.isDisabled(),true);
    assert.equal(worksheetCalls().at(-1).q.page,'3');
    await tab('dashboard').click();
    await ready('dashboard');
    await delay(450);
    assert.equal(await page.inputValue('#query'),'대시보드');
    assert.equal(await page.locator('.calling-sheet-results').count(),0);
    slow = false;
    // Two different programs mount calling-sheet.js with the same controls and API suffixes.
    await menu('callingSheetNotion');
    await page.locator('.calling-sheet-results [aria-label="2페이지"]').click();
    await page.waitForSelector('.calling-sheet-results [aria-current][aria-label="2페이지"]');
    await frames();
    assert.equal(worksheetCalls().at(-1).p,'/api/programs/callingSheetNotion/worksheet');
    await menu('callingAssign');
    assert.equal(await current(),'1');
    const start = worksheetCalls().length;
    await page.locator('.calling-sheet-results [aria-label="3페이지"]').click();
    await page.waitForSelector('.calling-sheet-results [aria-current][aria-label="3페이지"]');
    await frames();
    assert.deepEqual(worksheetCalls().slice(start).map(c=>c.p),['/api/programs/callingAssign/worksheet']);
    const idle = businessReads().length;
    await menu('callingSheetNotion');
    assert.equal(await current(),'2');
    await menu('callingAssign');
    assert.equal(await current(),'3');
    assert.equal(businessReads().length,idle);
    revision = ' 갱신';
    for (const [id,n] of [['callingAssign','3'],['callingSheetNotion','2']]) {
      if (id === 'callingSheetNotion') { await tab(id).click(); await ready(id); }
      const from = worksheetCalls().length;
      assert.equal(await page.locator('.calling-sheet-results').getByText(/갱신/).count(),0);
      if (id === 'callingAssign') assert.equal(await page.locator('.ca-tabs .calling-sheet-refresh').isVisible(),true);
      await refresh.click();
      await page.waitForSelector('.calling-sheet-refresh:enabled');
      assert.ok(await page.locator('.calling-sheet-results').getByText(/갱신/).count()>0);
      assert.deepEqual(worksheetCalls().slice(from).map(c=>[c.p,c.q.page]),[['/api/programs/'+id+'/worksheet',n]]);
      assert.equal(await current(),n);
    }
    assert.equal(await page.locator('.workspace-tab').count(),5);
    assert.equal(await page.evaluate(()=>{
      const box = document.querySelector('.workspace-strip').getBoundingClientRect();
      const tab = document.querySelector('.workspace-open[aria-current]').parentElement.getBoundingClientRect();
      return tab.left >= box.left-1 && tab.right <= box.right+1;
    }),true);
    await menu('dailyEvangelism');
    const date = page.locator('.daily-report-scope input[type=date]');
    await date.evaluate(input => {
      input.value = '2026-12-15';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.form.requestSubmit();
    });
    await page.locator('#daily-report-tab-targets').click();
    const targetFilter = page.getByPlaceholder('이름 또는 단계 검색');
    await targetFilter.fill('예시');
    await menu('callingSheet');
    assert.equal(await search.inputValue(),'가상');
    await menu('dailyEvangelism');
    assert.equal(await date.inputValue(),'2026-12-15');
    assert.equal(await targetFilter.inputValue(),'예시');
    assert.equal(await page.locator('#daily-report-tab-targets').getAttribute('aria-selected'),'true');
    assert.deepEqual(writes(),['/api/example/memberData']);
    await close('callingAssign');
    const reopened = worksheetCalls().length;
    await menu('callingAssign');
    assert.equal(await current(),'1');
    assert.equal(worksheetCalls().length,reopened+1);
    allowed = menus.filter(m => m.programId !== 'callingSheetNotion');
    await tab('callingSheetNotion').click();
    await page.waitForSelector('#workspace-tabs [data-tab-id=callingSheetNotion]',{state:'detached'});
    assert.equal(await page.locator('#main [data-program-id=callingSheetNotion]').count(),0);
    allowed = menus;
    await page.locator('.workspace-close-all').click();
    await ready('dashboard');
    assert.equal(await page.inputValue('#query'),'');
    assert.equal(await current(),'1');
    assert.equal(await page.locator('#workspace-tabs').isVisible(),false);
    await page.goBack();
    await ready('dashboard');
    assert.equal(await page.locator('#workspace-tabs').isVisible(),false);
    // A user without dashboard access returns to their first permitted menu.
    allowed = menus.filter(m => m.programId === 'callingSheet' || m.programId === 'regionalActivity');
    await page.reload();
    await ready('callingSheet');
    assert.equal(await current(),'1');
    assert.equal(await search.inputValue(),'');
    await menu('regionalActivity');
    await page.locator('.workspace-close-all').click();
    await ready('callingSheet');
    assert.equal(await page.locator('#workspace-tabs').isVisible(),false);
    assert.deepEqual(writes(),['/api/example/memberData']);
    assert.deepEqual(errors,[]);
    console.log(width,'OK',before);
  } catch(error) {
    console.error(width, errors, (await page.locator('#main').innerText()).slice(0,150));
    throw error;
  } finally { blockSave?.resolve();await page.close(); }
}
(async()=>{
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined});
  try { for (const width of [390,320,1440]) await run(browser,width); }
  finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
