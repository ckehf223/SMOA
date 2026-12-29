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
    { ...sample, id:'1', targetName:'가상과거', phone:'010-0000-0000', rounds:[{...first}], callStatus:'1차', roundRevisions:{} },
    { ...sample, ...afterOne, id:'2', targetName:'가상재시도', rounds:[first,{...first,code:'2',label:'2차',callerName:'가상담당',callerEmployeeId:'2',assignedAt:'2026-12-20T01:00:00Z'}], callStatus:'2차' },
    { ...sample, ...afterOne, id:'3', targetName:'가상완료', rounds:[first], callStatus:'1차' },
    { ...sample, id:'4', targetName:'가상신규', rounds:[], roundRevisions:{} },
  ];
  rows.push({ ...rows[0], id:'5',targetName:'가상추가',rounds:[{...first}] });
  const changes = [], results = [];
  let last, writable = true;
  const pendingFor = row => {
    const round = row.rounds.at(-1);
    return round && !row.roundResults[round.code] ? round : null;
  };
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, args = url.searchParams;
    if (url.origin === origin && p === '/api/programs/callingAssign/items/with-results' && req.method() === 'POST' && writable) {
      assert.equal(req.headers()['x-csrf-token'], 'fixture');
      const { items } = req.postDataJSON();
      assert.equal(items.length, 1);
      const [item] = items, [attempt] = item.attempts, row = rows[1];
      assert.deepEqual([item.id, item.rowVersion, attempt.action, attempt.roundCode, attempt.caller, attempt.result],
        [row.id, row.rowVersion, 'create', '2', '가상담당', '거절']);
      assert.match(attempt.requestId, /^[0-9a-f-]{36}$/i);
      results.push(attempt.requestId);
      if (results.length === 1) return route.fulfill({status:503,json:{message:'가상 저장 실패'}});
      row.roundResults = { ...row.roundResults, 2: { ...attempt, id: '11', rowVersion: '1' } };
      row.rowVersion++;
      return route.fulfill({json:{saved:1}});
    }
    if (url.origin === origin && p === '/api/programs/callingAssign/assignments' && req.method() === 'POST' && writable) {
      assert.equal(req.headers()['x-csrf-token'],'fixture');
      const {items} = req.postDataJSON();
      for (const item of items) {
        const row = rows.find(row=>row.id===item.id);
        assert.equal(item.rowVersion,row.rowVersion);
        assert.deepEqual(item.roundRevisions,row.roundRevisions);
        const round = pendingFor(row);
        assert.equal(item.code,round.code);
        if (item.remove) row.rounds.pop();
        else {
          assert.equal(item.reassign,true);
          assert.equal(item.callerEmployeeId,'3');
          round.callerEmployeeId = '3';
          round.callerName = '가상새담당';
        }
        row.rowVersion++;
      }
      changes.push(items);
      return route.fulfill({json:{saved:items.length}});
    }
    if (url.origin !== origin || req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json:me });
    if (p === '/api/auth/csrf') return route.fulfill({ json:{ headerName:'X-CSRF-TOKEN',token:'fixture' } });
    if (p.endsWith('/callingAssign/options')) return route.fulfill({json:{...respond(p,args,{}),canWrite:writable,canRecordAttempts:writable}});
    if (p.endsWith('/callingAssign/members')) return route.fulfill({json:[{id:'3',name:'가상새담당',regionCode:'R1',districtCode:'D1'}]});
    if (p.endsWith('/assignments/defaults')) return route.fulfill({ json:{configured:true,members:[]} });
    if (/\/items\/\d+\/worksheet$/.test(p)) return route.fulfill({json:{item:rows[Number(p.split('/').at(-2))-1]}});
    if (p.endsWith('/worksheet')) {
      last = args;
      const status = args.get('pending');
      if (!p.includes('/callingAssign/') && (status || args.has('includePendingCount'))) errors.push('콜링시트에 미진행 조건 적용');
      if (status === 'only' && [...args.keys()].some(key => /From|To|^rules$|^columns$|^callStatus$/.test(key))) errors.push(args.toString());
      const pending = rows.filter(pendingFor);
      const pendingCallers = [...Map.groupBy(pending, row=>pendingFor(row).callerEmployeeId)].map(([id,group])=>({
        key:'E:'+id,name:pendingFor(group[0]).callerName,count:group.length
      }));
      const filter = args.get('pendingCaller');
      const filtered = (status === 'only' ? pending : status === 'exclude' ? rows.filter(row=>!pendingFor(row)) : rows)
        .filter(row=>!filter || 'E:'+pendingFor(row).callerEmployeeId===filter)
        .filter(row=>row.targetName.includes(args.get('q') || ''));
      const page = Number(args.get('page')), size = status === 'only' ? 2 : Number(args.get('size'));
      return route.fulfill({json:{items:filtered.slice((page-1)*size,page*size),total:filtered.length,size,page,pendingTotal:pending.length,pendingCallers}});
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
  const tab = name => page.getByRole('tab',{name});
  const pending = page.getByRole('button',{name:/미진행\s*\d+건/});
  const list = page.locator('.pending-call-list li');
  const action = (name, label) => list.filter({hasText:name}).getByRole('button',{name:label,exact:true});
  const bulk = page.getByRole('region',{name:'미진행 일괄 변경'});
  const change = bulk.getByRole('button',{name:'콜링자 변경'});
  const cancel = bulk.getByRole('button',{name:'배분 취소'});
  const target = page.getByRole('dialog',{name:'대상자 정보',exact:true});
  const group = page.getByRole('group',{name:'콜링자별 미진행 건수'});
  const person = name => group.getByRole('button',{name});
  const main = id => page.locator('#main [data-program-id="'+id+'"]');
  const menu = async id=>{
    await page.evaluate(id=>document.querySelector('#nav [data-program-id="'+id+'"]').click(),id);
    await main(id).waitFor();
    await page.locator('.calling-sheet-module [id$="-sheet-panel"][aria-busy=false]').waitFor();
  };
  await page.goto(origin+'/#/callingAssign');
  await pending.waitFor();
  assert.equal(last.get('pending'),'exclude');
  await page.locator('.calling-sheet-pick').first().waitFor();
  await click(tab('1차콜링'));
  await page.waitForFunction(()=>document.querySelector('.calling-sheet-module [role=tab][aria-selected=true]')?.textContent.includes('1차콜링'));
  await click(pending);
  await list.nth(1).waitFor();
  assert.equal(last.get('pending'),'only');
  assert.equal(await list.getByRole('button',{name:/이력/}).count(),0);
  assert.deepEqual(await list.first().locator('.pending-actions button').allInnerTexts(), ['결과 입력', '콜링자 변경', '배분 취소']);
  assert.match(await list.first().innerText(),/가상과거[\s\S]*1차[\s\S]*가상콜러[\s\S]*2025-01-02/);
  assert.match(await list.nth(1).innerText(),/2차[\s\S]*가상담당/);
  assert.equal(await list.first().locator('.pending-phone').innerText(), rows[0].phone);
  assert.match(await list.nth(1).locator('.pending-phone').innerText(), /끝 0000/);
  assert.ok(await list.first().locator('.pending-phone').evaluate(el => {
    const name = el.previousElementSibling;
    return el.getBoundingClientRect().top >= name.getBoundingClientRect().bottom &&
      parseFloat(getComputedStyle(el).fontSize) < parseFloat(getComputedStyle(name).fontSize);
  }), '연락처가 이름 아래 작은 글씨로 표시됨');
  assert.equal(await page.locator('.calling-sheet-pick:visible').count(),0);
  await person(/가상콜러\s*2건/).waitFor();
  await person(/가상담당\s*1건/).waitFor();
  await screen('pending');
  assert.ok(await list.first().locator('.pending-actions').evaluate(el =>
    el.scrollWidth <= el.clientWidth + 1 && [...el.children].every(button => button.scrollWidth <= button.clientWidth + 1)),
  '행별 동작 단추 글자 잘림 없음 '+width);
  await click(button('가상과거'));
  await target.locator('dl.cd-info').waitFor();
  assert.match(await target.innerText(),/가상과거 · 대상자 정보[\s\S]*010-0000-0000[\s\S]*1차 콜링자[\s\S]*가상콜러/);
  assert.equal(await target.locator('input,select,textarea,[contenteditable=true]').count(),0);
  await screen('pending-target');
  await click(target.getByRole('button',{name:'닫기'}));
  const input = page.getByLabel('미진행 검색');
  await input.fill('재시도'); await input.press('Enter');
  await list.nth(1).waitFor({state:'hidden'});
  await list.first().getByText('가상재시도').waitFor();
  await click(button('초기화'));
  await list.nth(1).waitFor();
  await click(button('결과 입력').first());
  const dialog = page.locator('dialog.cd-personal-attempt[open]');
  await dialog.waitFor();
  assert.ok((await dialog.locator('.cd-info').innerText()).includes(rows[0].phone));
  await screen('pending-result');
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  const check = name => page.getByRole('checkbox',{name,exact:true});
  await click(check('가상과거 1차 선택'));
  await click(person(/가상콜러\s*2건/));
  await check('가상추가 1차 선택').waitFor();
  assert.equal(last.get('pendingCaller'),'E:1');
  assert.equal(await bulk.count(),0);
  await click(check('전체 선택'));
  await change.waitFor();
  await screen('pending-bulk');
  assert.ok(await change.evaluate(el=>{
    const box = el.getBoundingClientRect();
    return box.bottom <= document.querySelector('#workspace-tabs').getBoundingClientRect().top &&
      el.contains(document.elementFromPoint(box.x+box.width/2, box.y+box.height/2));
  }), '하단 탭 위에 일괄 변경 단추 표시 '+width);
  await click(change);
  page.once('dialog', d=>d.accept());
  await click(page.getByRole('button',{name:/가상새담당/}));
  await person(/가상새담당\s*2건/).waitFor();
  await check('가상재시도 2차 선택').waitFor();
  assert.deepEqual(changes[0].map(x=>x.id),['1','5']);
  await click(check('가상과거 1차 선택'));
  await click(button('다음 페이지'));
  await click(check('가상추가 1차 선택'));
  await button('선택 2건 해제').waitFor();
  page.once('dialog',d=>d.dismiss());
  await click(cancel);
  assert.equal(changes.length,1);
  page.once('dialog',d=>d.accept());
  await click(cancel);
  await person(/전체\s*1건/).waitFor();
  await check('가상재시도 2차 선택').waitFor();
  assert.deepEqual(changes[1].map(x=>[x.id,x.remove]),[['1',true],['5',true]]);
  rows.push({ ...sample, id:'6', targetName:'가상다음', phoneLast4:'', rounds:[first], roundRevisions:{} });
  await click(person(/전체\s*1건/));
  await list.nth(1).waitFor();
  assert.equal(await list.nth(1).locator('.pending-phone').count(),0);
  await click(list.first().getByRole('button',{name:'결과 입력'}));
  await dialog.getByText('이전 통화 1건').waitFor();
  assert.match(await dialog.locator('.cd-info').innerText(), /끝 0000[\s\S]*이전 결과[\s\S]*부재/);
  await click(dialog.getByRole('combobox',{name:/콜링 결과/}));
  await click(page.getByRole('option',{name:'거절',exact:true}));
  await dialog.locator('textarea').fill('가상 메모');
  await click(button('저장 후 다음'));
  await dialog.locator('[role=status]').filter({hasText:/실패|오류|다시|잠시/}).waitFor();
  assert.equal(await dialog.locator('textarea').inputValue(), '가상 메모');
  await click(button('저장 후 다음'));
  await dialog.locator('h3').filter({hasText:'가상다음'}).waitFor();
  assert.equal(await dialog.locator('textarea').inputValue(), '');
  assert.equal(results.length,2);
  assert.equal(results[0],results[1]);
  await click(dialog.getByRole('button',{name:'닫기'}));
  await person(/전체\s*1건/).waitFor();
  assert.equal(await list.filter({hasText:'가상재시도'}).count(),0);
  // 다른 행이 체크된 상태에서도 개별 동작은 누른 행의 현재 차수만 변경한다.
  rows.push({ ...sample, ...afterOne, id:'7', targetName:'가상개별', callStatus:'2차',
    rounds:[first,{...first,code:'2',label:'2차',callerEmployeeId:'2',callerName:'가상담당'}] });
  await click(person(/전체\s*1건/));
  await action('가상개별','콜링자 변경').waitFor();
  await click(check('가상다음 1차 선택'));
  await click(action('가상개별','콜링자 변경'));
  let question;
  page.once('dialog',d=>{ question=d.message(); return d.accept(); });
  const newCaller = page.locator('dialog[open]').getByRole('button',{name:/가상새담당/});
  await click(newCaller);
  await person(/가상새담당\s*1건/).waitFor();
  assert.match(question,/가상개별 · 2차[\s\S]*가상새담당/);
  assert.deepEqual(changes[2].map(x=>[x.id,x.code,x.reassign]),[['7','2',true]]);
  await click(action('가상개별','콜링자 변경'));
  await click(newCaller);
  await newCaller.waitFor({state:'hidden'});
  assert.equal(changes.length,3,'기존 콜링자 선택 시 저장하지 않음');
  await click(check('가상다음 1차 선택'));
  page.once('dialog',d=>{ question=d.message(); return d.accept(); });
  await click(action('가상개별','배분 취소'));
  await person(/전체\s*1건/).waitFor();
  assert.match(question,/가상개별 · 2차[\s\S]*배분을 취소/);
  assert.deepEqual(changes[3].map(x=>[x.id,x.code,x.remove]),[['7','2',true]]);
  assert.equal(rows[6].rounds.length,1);
  assert.equal(rows[6].roundResults[1].result,'부재');
  await click(button('배분하기'));
  await tab('1차콜링').waitFor();
  await page.locator('.calling-sheet-module [id$="-sheet-panel"][aria-busy=false]').waitFor();
  assert.equal(last.get('pending'),'exclude');
  assert.equal(await tab('1차콜링').getAttribute('aria-selected'),'true');
  for (const id of ['callingSheetNotion','callingSheet']) {
    await menu(id);
    if (id === 'callingSheetNotion') {
      await click(tab('2차콜링'));
      await page.waitForFunction(()=>document.querySelector('.calling-sheet-module [role=tab][aria-selected=true]')?.textContent.includes('2차콜링'));
      await page.locator('.calling-sheet-module [id$="-sheet-panel"][aria-busy=false]').waitFor();
    }
    assert.equal(last.has('pending'),false);
    assert.equal(last.has('includePendingCount'),false);
    assert.equal(await page.locator('.pending-switch,.pending-calls,.pending-badge').count(),0);
    await page.waitForFunction(()=>document.querySelector('#main').innerText.includes('가상재시도') || [...document.querySelectorAll('#main input')].some(e=>e.value==='가상재시도'));
    await screen(id);
  }
  writable = false;
  await menu('callingAssign');
  await page.reload();
  await pending.waitFor();
  await click(pending);
  await list.first().waitFor();
  assert.equal(await page.locator('.pending-calls input[type=checkbox]').count(),0);
  assert.equal(await list.getByRole('button',{name:/이력/}).count(),0);
  assert.equal(await list.locator('.pending-actions').count(),0);
  assert.equal(await button('결과 입력').count(),0);
  assert.equal(await button('콜링자 변경').count(),0);
  assert.equal(await button('배분 취소').count(),0);
  await click(button('가상다음'));
  await target.locator('dl.cd-info').waitFor();
  assert.equal(await target.locator('input,select,textarea,[contenteditable=true]').count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,height,'미진행 집계와 필터, 대상자 정보, 개별·선택 변경 및 취소, 페이지 간 선택, 읽기 권한, 시트 복원 통과');
  await page.close();
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try { await Promise.all([[320,568],[390,844],[740,360],[1366,900]].map(([width,height])=>run(browser,width,height))); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
