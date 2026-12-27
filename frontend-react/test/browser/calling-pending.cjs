// npm run build:spring 후 node test/browser/calling-pending.cjs. 가상 자료만 허용한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test';

async function run(browser, width, height) {
  const mobile = width < 800, errors = [];
  const page = await browser.newPage({ viewport: { width, height }, locale:'ko-KR', isMobile: mobile, hasTouch: mobile,
    colorScheme: width === 390 ? 'dark' : 'light' });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  const sample = respond('/api/programs/callingAssign/worksheet',new URLSearchParams(),{}).items[0];
  const first = { ...sample.rounds[1], assignedAt:'2025-01-01T15:00:00Z' };
  const afterOne = { roundResults:{ 1:{ id:'5', roundCode:'1', result:'부재', caller:'가상콜러' } }, roundRevisions:{ 1:'r1' }, callResult:'부재' };
  const rows = [
    { ...sample, id:'1', targetName:'가상과거', rounds:[first], callStatus:'1차', roundRevisions:{} },
    { ...sample, ...afterOne, id:'2', targetName:'가상재시도', rounds:[first,{...first,code:'2',label:'2차',callerName:'가상담당',assignedAt:'2026-12-20T01:00:00Z'}], callStatus:'2차' },
    { ...sample, ...afterOne, id:'3', targetName:'가상완료', rounds:[first], callStatus:'1차' },
    { ...sample, id:'4', targetName:'가상신규', rounds:[], roundRevisions:{} },
  ];
  let last;
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, args = url.searchParams;
    if (url.origin !== origin || req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json:me });
    if (p === '/api/auth/csrf') return route.fulfill({ json:{ headerName:'X-CSRF-TOKEN',token:'fixture' } });
    if (p.endsWith('/assignments/defaults')) return route.fulfill({ json:{configured:true,members:[]} });
    if (/\/items\/\d+\/worksheet$/.test(p)) return route.fulfill({json:{item:rows[Number(p.split('/').at(-2))-1]}});
    if (p.endsWith('/worksheet')) {
      last = args;
      const status = args.get('pending');
      if ((status !== 'only' || args.has('q')) && args.get('includePendingCount') !== 'true') errors.push('누락된 미진행 건수');
      if (status === 'only' && [...args.keys()].some(key => /From|To|^rules$|^columns$|^callStatus$/.test(key))) errors.push(args.toString());
      const items = (status === 'only' ? rows.slice(0,2) : status === 'exclude' ? rows.slice(2) : rows)
        .filter(row=>row.targetName.includes(args.get('q') || ''));
      return route.fulfill({json:{items,total:items.length,size:Number(args.get('size')),page:1,pendingTotal:2}});
    }
    if (p.startsWith('/api/')) return route.fulfill({ json:respond(p,args,{}) ?? {} });
    const file = path.join(dist,p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path:file }) : route.fulfill({ status:404 });
  });
  const screen = async name => {
    if (process.env.CALLING_SHOTS) {
      fs.mkdirSync(process.env.CALLING_SHOTS,{recursive:true});
      await page.screenshot({path:path.join(process.env.CALLING_SHOTS,name+'-'+width+'.png')});
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),name);
  };
  const click = el => mobile ? el.tap() : el.click();
  const button = name => page.getByRole('button',{name,exact:true});
  const pending = page.getByRole('button',{name:/미진행\s*2건/});
  const list = page.locator('.pending-call-list li');
  for (const program of ['callingAssign','callingSheetNotion','callingSheet']) {
    if (program === 'callingAssign') await page.goto(origin + '/#/' + program);
    else await page.evaluate(id=>document.querySelector('#nav [data-program-id="'+id+'"]').click(),program);
    await page.locator('#main [data-program-id="'+program+'"]').waitFor();
    await pending.waitFor().catch(async err => { console.log(width,program,errors,(await page.locator('body').innerText()).slice(0,350),last?.toString()); throw err; });
    if (program === 'callingAssign') {
      assert.equal(last.get('pending'),'exclude');
      await page.locator('.calling-sheet-pick').first().waitFor();
    }
    if (program !== 'callingSheet') {
      await click(page.getByRole('tab',{name:'1차콜링'}));
      await page.waitForFunction(()=>document.querySelector('.calling-sheet-module [aria-busy="false"]') && document.querySelector('.calling-sheet-module [role=tab][aria-selected=true]')?.textContent.includes('1차콜링'));
      assert.equal(last.get('pending'),'exclude');
    }
    await click(pending);
    await list.nth(1).waitFor();
    assert.equal(last.get('pending'),'only');
    assert.equal(await list.count(),2);
    assert.match(await list.first().innerText(),/가상과거[\s\S]*1차[\s\S]*가상콜러[\s\S]*2025-01-02/);
    assert.match(await list.nth(1).innerText(),/2차[\s\S]*가상담당/);
    assert.equal(await page.locator('.calling-sheet-pick:visible').count(),0);
    await screen(program);
    const input = page.getByLabel('미진행 검색');
    await input.fill('재시도');
    await input.press('Enter');
    await list.nth(1).waitFor({state:'hidden'});
    await list.first().getByText('가상재시도').waitFor();
    await click(button('초기화'));
    await list.nth(1).waitFor();
    await click(button('결과 입력').first());
    await page.locator('.calling-sheet-attempt-dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({state:'hidden'});
    await click(button(program === 'callingAssign' ? '배분하기' : '목록으로'));
    await page.locator('.calling-sheet-module [role=tabpanel][aria-busy=false], .calling-sheet-module [id$="-sheet-panel"][aria-busy=false]').first().waitFor();
    await page.waitForFunction(()=>!document.querySelector('.pending-calls') && !!document.querySelector('.calling-sheet-module [id$="-sheet-panel"][aria-busy=false]'));
    assert.equal(last.get('pending'),program === 'callingSheet' ? null : 'exclude');
    if (program !== 'callingSheet') assert.equal(await page.getByRole('tab',{name:'1차콜링'}).getAttribute('aria-selected'),'true');

  }
  assert.deepEqual(errors,[]);
  console.log(width,height,'배분하기·콜링시트 2종 미진행, 이전 배분, 검색, 결과 입력창, 선택 차단, 필터 복원 통과');
  await page.close();
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try { await Promise.all([[320,568],[390,844],[740,360],[1366,900]].map(([width,height])=>run(browser,width,height))); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
