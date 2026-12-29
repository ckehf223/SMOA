// npm run build 후 node test/browser/workspace.cjs. 모든 HTTP 요청은 여기서 끝난다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const server = process.argv.includes('--spring');
const root = path.join(__dirname, '../../..'), dist = path.join(root, server ? 'frontend-react/dist-spring' : 'frontend-react/dist');
const origin = 'https://react.test/';
const writes = ['/api/programs/callingSheetNotion/items','/api/programs/callingDistribute/result-colors'];
const daily = '/api/programs/dailyEvangelism/data';
const scope = { date: '2026-12-22', regionCode: 'R1', districtCode: 'D1' };

function report(context) {
  const targets = ['NEW','KEEP','NEW','NEW'].map((reportGroup, i) => ({
    personId: String(i+1), name:'가상대상'+(i+1), reportGroup, status: i === 2 ? 'DROPPED' : 'ACTIVE',
    stageCode: i === 3 ? 'BC' : 'CB', stageName: i === 3 ? '복C' : '찾B',
  }));
  return { ...context, ...scope, targets, members: [], confirmed: false, latestConfirmedDate: null,
    stages: [{ code:'CB', name:'찾B' }, { code:'BC', name:'복C' }], qualificationDecisions:{1:'O',2:'X',3:'X',4:'O'} };
}

async function run(browser, width, all) {
  const page = await browser.newPage({ viewport:{ width, height:840 }, locale:'ko-KR', timezoneId:'Asia/Seoul', isMobile:width < 700, hasTouch:width < 700 });
  const requests = [], errors = [], versions = {}, captured = [];
  // 공용 보기를 쓰는 두 메뉴는 복귀할 때마다 보기와 순서만 다시 읽는다.
  const checkReturn = (id, start, visits) => {
    const expected = ['callingSheetNotion', 'callingAssign'].includes(id)
      ? Array.from({ length: visits }, () => ['views', 'view-order'].map(key => '/api/programs/' + id + '/notion/' + key)).flat()
      : [];
    assert.deepEqual(requests.slice(start).sort(), expected.sort(), id + ' 복귀 시 조회 범위');
  };
  let release, releaseCalendar, sessionRequests = 0;
  const calendarGate = new Promise(resolve => { releaseCalendar = resolve; });
  const submitted = new Promise(resolve => { release = resolve; });
  let finishSearch;
  const searchGate = new Promise(resolve => { finishSearch = resolve; });
  let account = me, reasons = false;
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem('smoa.calling-distribute.v1.test', JSON.stringify({ me:{ id:'1', name:'가상콜러' } }));
    localStorage.setItem('smoa.calling-assign.v1', JSON.stringify({ team:[{ id:'1', name:'가상활동자1' }] }));
  });
  page.on('console', e => { if (e.type() === 'error' && /Content Security Policy/i.test(e.text())) errors.push(e.text().slice(0,100)); });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (server && url.origin === 'https://react.test' && p === '/api/auth/csrf' && req.method() === 'GET')
      return route.fulfill({ json:{headerName:'X-CSRF-TOKEN',token:'fixture-csrf'} });
    if (server && url.origin === 'https://react.test' && writes.includes(p) && req.method() !== 'GET') {
      if (req.headers()['x-csrf-token'] !== 'fixture-csrf') errors.push('CSRF 누락');
      captured.push({ path:p, method:req.method(), data:req.postDataJSON() });
      if (p === writes[0]) await submitted;
      return route.fulfill({json:p === writes[0] ? { id:'99' } : { '부재':'blue', '만픽':'purple' }});
    }
    if (url.origin !== 'https://react.test' || req.method() !== 'GET') {
      errors.push(req.method()+' '+p);
      return route.abort();
    }
    if (!p.startsWith('/api/')) {
      const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
      const headers = server && p === '/' ? { 'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" } : {};
      return fs.existsSync(file) ? route.fulfill({ path:file, headers }) : route.fulfill({ status:404, body:'' });
    }
    if (p === '/api/auth/me') {
      sessionRequests++;
      return route.fulfill({ json:account, headers:{'Cache-Control':'no-store'} });
    }
    if (p === '/api/auth/calendar') await calendarGate;
    if (p.endsWith('/callingAssign/members') && url.searchParams.get('q') === '가상활동자') await searchGate;
    requests.push(p);
    let data = respond(p === '/api/programs/callingDistribute/worksheet' ? '/api/programs/callingAssign/assignments' : p, url.searchParams, {});
    if (p.endsWith('/defaults')) data = { configured:true, members:[{ id:'1', name:'가상활동자1' }] };
    if (p.endsWith('/callingSheet/worksheet')) {
      const n = Number(url.searchParams.get('page'));
      data = { ...data, total:101, page:n, size:Number(url.searchParams.get('size')) };
      if (n === 2) data = { ...data, items:data.items.map(row=>({...row, targetName:'둘째페이지'+row.id})) };
      if (versions[p] && n !== 2) errors.push('새로고침 시 페이지 초기화');
    }
    if (p.endsWith('/worksheet') && versions[p]) {
      data = { ...data, items:data.items.map(row => ({ ...row, targetName:'갱신대상'+row.id })) };
    }
    if (reasons && p === daily+'/context') data = report(data);
    if (p === daily+'/holds') data = { items:[] };
    if (p === daily+'/targets/1/qualification') {
      for (const [key,value] of Object.entries(scope)) if (url.searchParams.get(key) !== value) errors.push(key);
      data = { decision:'O', finalDecision:'O', automaticDecision:'X', checks:['AGE','TRAVEL','FIELD'].map(code => ({ code, verdict:'PASS', detail:code+' 근거' })) };
    }
    if (data === undefined) errors.push('응답 없음 '+p);
    return route.fulfill({ status:data === undefined ? 404 : 200, json:data ?? {} });
  });

  const tab = id => page.locator('.workspace-tab[data-tab-id="'+id+'"]');
  const ready = async id => {
    await page.waitForSelector('#main:not([aria-busy]) [data-program-id="'+id+'"]');
    await page.waitForTimeout(180);
    if (server) {
      assert.equal(page.url(), origin, id + ' 주소창에는 루트 경로만 표시');
      assert.equal(await page.locator('#sidebar a:not([href="/"])').count(), 0, '메뉴·홈·비밀번호 변경 링크 주소');
    }
    assert.equal(await page.locator('.program-page').count(), 1, id);
    const item = account.menus.find(menu => menu.programId === id);
    const path = item.group.split('/').map(name => name.trim()).filter(Boolean);
    assert.deepEqual(await page.locator('.topbar .breadcrumb > *').allTextContents(), [...path, item.name]);
    const star = page.locator('.topbar .screen-favorite');
    assert.equal(await star.getAttribute('aria-label'), item.name + ' 즐겨찾기');
    const bounds = await star.boundingBox();
    assert.ok(bounds && bounds.x + bounds.width <= width + 1 && bounds.x > width / 2, id + ' 오른쪽 즐겨찾기');
    if (width <= 760) assert.ok(bounds.width >= 44 && bounds.height >= 44, id + ' 터치 영역');
    assert.deepEqual(errors, []);
  };
  const menu = async id => {
    await page.evaluate(id => document.querySelector('#nav [data-program-id="'+id+'"]').click(), id);
    await ready(id);
  };
  const open = async id => { await tab(id).locator('.workspace-open').click(); await ready(id); };
  const body = page.locator('.program-body');
  const mark = () => body.evaluate(el => {
    el.dataset.checked = 'true';
    const box = [...el.querySelectorAll('div')].find(d => d.scrollWidth > d.clientWidth+50 && getComputedStyle(d).overflowX === 'auto');
    if (box) { box.scrollLeft = 46; box.dataset.scrollCheck = 'true'; }
    window.scrollTo(0, 140);
  });
  const state = () => body.evaluate(el => [el.dataset.checked, el.innerText, scrollY, el.querySelector('[data-scroll-check]')?.scrollLeft]);
  const toggle = page.locator('.workspace-list-toggle'), choices = page.locator('.workspace-choices button');
  const pick = locator => width <= 760 ? locator.tap() : locator.click();
  const closeAll = async () => {
    if (width <= 760) await pick(toggle);
    await pick(page.locator('.workspace-close-all'));
    // 현재 화면이 이미 대시보드이면 닫기 전의 본문을 새 홈으로 오인하지 않도록 기다린다.
    await page.locator('#workspace-tabs').waitFor({state:'hidden'});
    await ready('dashboard');
    assert.equal(await page.locator('#workspace-tabs').isVisible(), false);
    assert.equal(await page.locator('.workspace-tab').count(), 1);
  };
  // 달력 응답을 보류한 상태에서도 대시보드 구역 요청은 출발해야 한다.
  const options = page.waitForRequest(req => new URL(req.url()).pathname === '/api/programs/dashboard/options');
  try { await Promise.all([page.goto(origin),options]); } finally { releaseCalendar(); }
  await ready('dashboard');
  assert.equal(sessionRequests,1,'시작 시 계정 중복 요청');
  assert.equal(await page.locator('.local-banner').count(),server ? 0 : 1);
  if (all) {
    // 알림봇 권한은 응답에 남아 있어도 설정 탭으로 통합되어 별도 작업 탭은 열리지 않는다.
    const entries = me.menus.filter(item => item.programId !== 'telegramSettings');
    assert.equal(await page.locator('#nav a[data-program-id="telegramSettings"]').count(), 0);
    for (const {programId:id} of entries.slice(1)) {
      await menu(id);
      if (id === 'settings') await page.getByRole('tab', { name: '텔레그램 연동', exact: true }).waitFor();
      await mark();
      await page.waitForTimeout(100);
      const before = await state(), start = requests.length;
      await menu('dashboard'); await open(id);
      assert.deepEqual(await state(), before, id+' 탭 복원');
      await open('dashboard'); await menu(id);
      assert.deepEqual(await state(), before, id+' 메뉴 복원');
      checkReturn(id, start, 2);
    }
    await pick(toggle);
    assert.equal(await choices.count(),entries.length);
    assert.ok(await choices.last().evaluate(el => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom+1));
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await ready('dashboard');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await closeAll();
    console.log(width, '왕복 '+entries.length+'개 메뉴 통과');
  }
  for (const id of ['callingSheet', 'callingSheetNotion', 'callingAssign']) {
    await menu(id);
    const reload = page.locator('main .calling-sheet-refresh');
    await reload.waitFor();
    const box = await reload.boundingBox();
    assert.ok(box.x >= 0 && box.x+box.width <= width+1 && box.y < 460, id+' 버튼 위치');
    const sheet = '/api/programs/'+id+'/worksheet';
    const start = requests.length;
    await menu('dashboard'); await open(id);
    await menu('dashboard'); await menu(id);
    await page.goBack(); await ready('dashboard');
    await page.goForward(); await ready(id);
    checkReturn(id, start, 3);
    if (id !== 'callingSheet') {
      await page.locator('.notion-row-menu-trigger').first().click();
      const duplicate = page.getByRole('button',{ name:'복제', exact:true });
      if (id === 'callingSheetNotion') {
        await duplicate.click();
        const form = page.getByRole('dialog',{ name:'콜링시트 복제' });
        await form.waitFor();
        assert.equal(await form.locator('input[type=text][required]').first().inputValue(),'가상대상1');
        assert.equal(await form.locator('input[type=tel]').inputValue(),'');
        assert.match(await form.innerText(), /0차/);
        assert.match(await form.innerText(), /신청 연결과 배정, 통화 이력은 복제하지 않습니다/);
        const post = server && page.waitForRequest(r=>r.method()==='POST' && new URL(r.url()).pathname===writes[0]);
        await form.getByRole('button',{name:'저장',exact:true}).click();
        if (server) {
          await post;
          // 저장 응답이 지연된 동안 뒤로가기나 메뉴 이벤트가 발생해도 탭이 바뀌면 안 된다.
          try {
            await page.evaluate(() => document.querySelector('#nav [data-program-id=dashboard]').click());
            await page.getByText('요청을 처리하고 있습니다. 완료 후 이동해 주세요.', {exact:true}).waitFor({state:'attached'});
            assert.equal(await form.isVisible(),true);
          } finally { release(); }
          await form.waitFor({state:'hidden'});
          const [saved] = captured;
          assert.equal(saved.method,'POST');
          assert.equal(saved.path,writes[0]);
          assert.equal(saved.data.targetName,'가상대상1');
          for (const key of ['id','applicationId','phone','assignedUserId','rounds','roundResults','rowVersion']) assert.ok(!(key in saved.data),key);
          await page.waitForTimeout(300);
        } else await form.getByText(/저장하거나 전송하지 않았습니다/).waitFor();
      } else assert.equal(await duplicate.count(),0);
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({state:'hidden'});
    }
    if (id === 'callingSheet') {
      await page.getByRole('button',{name:'다음 페이지',exact:true}).first().click();
      await page.getByText('둘째페이지1',{exact:true}).first().waitFor();
      const start = requests.length;
      await menu('dashboard'); await open(id);
      assert.deepEqual(requests.slice(start), []);
      assert.equal(await page.getByText('둘째페이지1',{exact:true}).first().isVisible(),true);
    }
    const pos = requests.length;
    versions[sheet] = true;
    await reload.click();
    await page.waitForTimeout(400);
    const hits = requests.slice(pos);
    assert.equal(hits.filter(p => p === sheet).length, 1, id+' 수동 조회 '+hits);
    assert.ok(hits.every(p => p === sheet || id === 'callingAssign' && p.endsWith('/callingAssign/assignments')), '타 화면 조회 '+hits);
    assert.ok(await body.evaluate(el => el.innerText.includes('갱신대상1') || [...el.querySelectorAll('input')].some(e=>e.value==='갱신대상1')),id+' 갱신');
  }
  await page.getByRole('button',{name:'배분 내역',exact:true}).click();
  const historySearch = page.getByLabel('배분 내역 검색');
  await historySearch.fill('가상대상2');
  await historySearch.blur(); // 모바일 키보드가 열린 동안 탭은 숨겨진다.
  const saved = requests.length;
  const selected = tab('callingAssign').locator('.workspace-open');
  await selected.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.workspace-open:focus').innerText(), '콜링시트(노션)');
  await page.keyboard.press('End');
  assert.ok(await selected.evaluate(el => el === document.activeElement));
  await pick(toggle);
  await page.locator('#workspace-list').waitFor();
  assert.equal(await choices.count(),4);
  assert.ok(await page.locator('#workspace-list').evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom < innerHeight;
  }));
  await page.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.ok(await toggle.evaluate(el => el === document.activeElement));
  await pick(toggle);
  await pick(choices.filter({hasText:/^콜링시트$/}));
  await ready('callingSheet');
  assert.ok(await tab('callingSheet').evaluate(el => {
    const strip = el.parentElement.getBoundingClientRect(), box = el.getBoundingClientRect();
    return box.left >= strip.left-1 && box.right <= strip.right+1;
  }));
  await menu('callingAssign');
  await menu('dashboard'); await open('callingAssign');
  assert.equal(await historySearch.inputValue(), '가상대상2');
  checkReturn('callingAssign', saved, 2);
  await page.reload();
  await ready('callingAssign');
  await historySearch.waitFor();
  assert.equal(await historySearch.inputValue(), '가상대상2');
  assert.ok(requests.slice(saved).some(p => p.endsWith('/assignments')), '브라우저 새로고침은 새로 조회');
  await open('callingSheet');
  assert.ok(await page.getByRole('button',{name:'2페이지', exact:true}).first().getAttribute('aria-current') === 'page');
  await open('callingAssign');
  await tab('callingSheetNotion').locator('.workspace-close').click();
  assert.equal(await tab('callingSheetNotion').count(),0);
  await tab('callingAssign').locator('.workspace-close').click();
  await ready('callingSheet');
  const pos = requests.length;
  await menu('callingSheetNotion');
  assert.ok(requests.slice(pos).some(p=>p.endsWith('/worksheet')), '닫힌 탭은 새로 조회');
  await closeAll();
  await page.goBack(); await ready('dashboard');
  assert.equal(await page.locator('.workspace-tab').count(),1);
  await menu('callingDistribute');
  const name = page.locator('.cd-name-search input');
  await name.fill('가상대상2');
  await menu('dashboard'); await open('callingDistribute');
  assert.equal(await name.inputValue(), '가상대상2');
  await page.locator('.result-color-settings').click();
  await page.getByRole('button',{name:'부재 색상 변경'}).click();
  await page.getByRole('button',{name:'파란색'}).click();
  if (server) {
    await page.locator('.result-colors').waitFor({state:'hidden'});
    assert.equal(captured.length,2);
    assert.deepEqual(captured[1],{path:writes[1],method:'PUT',data:{value:'부재',color:'blue',previous:'orange'}});
  } else await page.locator('.calling-result-feedback').filter({hasText:'저장하거나 전송하지 않았습니다'}).waitFor();
  await page.keyboard.press('Escape');
  await menu('dashboard');
  account = { ...me, menus:me.menus.filter(m=>m.programId !== 'callingDistribute') };
  await tab('callingDistribute').locator('.workspace-open').click();
  await tab('callingDistribute').waitFor({state:'detached'});
  await ready('dashboard');
  assert.equal(await tab('callingDistribute').count(),0, '권한 회수 시 탭 제거');
  account = me;
  await menu('callingAssign');
  await historySearch.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'+ 콜링자',exact:true}).click();
  const chooser = page.locator('.member-picker-dialog');
  const choice = chooser.locator('.member-picker-choice').first();
  await choice.waitFor();
  const original = await choice.elementHandle();
  try {
    const search = page.waitForRequest(req => {
      const url = new URL(req.url());
      return url.pathname.endsWith('/callingAssign/members') && url.searchParams.get('q') === '가상활동자';
    });
    await chooser.getByRole('searchbox').fill('가상활동자');
    await search;
    await chooser.locator('.member-picker-results[aria-busy=true]').waitFor();
    await original.evaluate(button => {
      if (!button.isConnected) throw Error('검색 중 선택할 수 있는 구성원이 사라짐');
      const mousedown = new MouseEvent('mousedown',{ bubbles:true, cancelable:true, button:0 });
      if (button.dispatchEvent(mousedown)) throw Error('한글 입력 중 클릭이 검색창 포커스를 잃게 함');
    });
  } finally { finishSearch(); }
  await chooser.locator('.member-picker-results[aria-busy=false]').waitFor();
  assert.ok(await original.evaluate(button => button.isConnected));
  await choice.click();
  await chooser.waitFor({state:'hidden'});
  reasons = true;
  await page.goto(origin+(server?'#/':'')+'dailyEvangelism?'+new URLSearchParams({...scope,tab:'targets'}));
  await ready('dailyEvangelism');
  const badge = page.getByTitle('합자 판별 근거 보기',{exact:true});
  assert.equal(await badge.count(),1, '신규 찾B만 판별');
  await badge.click();
  const dialog = page.locator('.daily-opinion-dialog');
  await dialog.getByText('관리자 최종 판정').waitFor();
  const detail = await dialog.innerText();
  for (const text of ['자동 판별','AGE 근거','TRAVEL 근거','FIELD 근거']) assert.ok(detail.includes(text), text);
  assert.equal(await dialog.locator('button').count(),1);
  if (server) {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    // 앞에서 바꾼 가상 계정 권한을 새 세션 조회에 반영한 뒤 주소 이동만 검사한다.
    await page.reload();
    await ready('dailyEvangelism');
    // 이전 해시 링크로 연속 이동해도 실제 업무 탭은 바뀌고 주소는 루트에 머문다.
    for (const id of ['regionalActivity', 'diagnostics', 'findingStats']) {
      await page.goto(origin + '#/' + id);
      await ready(id);
    }
    await page.goBack();
    await ready('diagnostics');
    await page.goForward();
    await ready('findingStats');
    await menu('regionalActivity');
    await page.reload();
    await ready('regionalActivity');
    await page.goBack();
    await ready('findingStats');
    await page.goForward();
    await ready('regionalActivity');
  }
  assert.deepEqual(errors, []);
  console.log(width, '새로고침·복제·닫기·조회 조건·권한·결과 색상·판별 근거 통과');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined });
  try {
    const widths = process.argv.slice(2).filter(arg=>arg !== '--spring').map(Number);
    await Promise.all((widths.length ? widths : [320,390,1366]).map(w => run(browser,w,w !== 320 && !process.env.QUICK)));
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode = 1; });
