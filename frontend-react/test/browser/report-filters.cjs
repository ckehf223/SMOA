// npm run build:spring 후 node test/browser/report-filters.cjs. 실제 서버와 DB는 사용하지 않는다.
const path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test';
const errors = [];
async function run(browser,width) {
  let page;
  let failure = false, nextPeriod = false;
  const routeApp = async route => {
    const req=route.request(), url=new URL(req.url()), p=url.pathname, params=url.searchParams;
    if (url.origin!==origin || req.method()!=='GET'){errors.push(p);return route.abort();}
    if (p.startsWith('/api/')) {
      if(p.endsWith('/diagnostics/export/summary.xlsx')) return route.fulfill({contentType:'application/octet-stream',body:'fixture'});
      if(failure && /\/(?:diagnostics\/data\/venue|findingStats\/data\/summary)$/.test(p)) return route.fulfill({status:400,json:{message:'가상 조회 실패'}});
      const body=respond(p,params,{});
      if(!body){errors.push(p);return route.abort();}
      if(p.endsWith('/regionalActivity/data/list')){
          if(failure) return route.fulfill({status:400,json:{message:'가상 조회 실패'}});
          body.monthlyMembers = [{...body.items[0], name:'가상구성원',currentRecord:body.items[0]},{name:'가상신규',editable:true}];
      }
      if(p.endsWith('/diagnostics/data/summary')){
          body.activity.cells = [{...body.activity.cells[0],place:nextPeriod?'가상장소B':'가상장소A',hour:nextPeriod?12:11}];
      }
      return route.fulfill({json:body});
    }
    return route.fulfill({path:path.join(dist,p.startsWith('/assets/')?p:'index.html')});
  };
  async function open(program) {
    await page?.close();
    page = await browser.newPage({viewport:{width,height:860},locale:'ko-KR'});
    page.setDefaultTimeout(15000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',routeApp);
    await page.goto(origin+'/#/'+program);
    console.log(width, program);
  }
  await open('regionalActivity?month=2026-12');
  const button=name=>page.getByRole('button',{name,exact:true});
  // 월별 표에서 일자를 바로 선택하고, 구역 조회 실패 시 이전 표 보호를 확인한다.
  await button('조회일 선택').click();
  await page.locator('.regional-filters button[aria-expanded="true"]').waitFor();
  await page.keyboard.press('Escape');
  await button('월별').click();
  const scope=page.locator('.regional-filters select');
  await scope.selectOption({label:'1구역'});
  await page.locator('.regional-summary p').filter({hasText:'1구역 ·'}).first().waitFor();
  failure=true;
  await scope.selectOption({label:'2구역'});
  await page.locator('.regional-query-message [role=alert],.regional-query-message .error').first().waitFor();
  assert.match(await page.locator('.regional-summary p').first().innerText(),/1구역/);
  assert(await button('엑셀 내보내기').isDisabled());
  assert(await button('엑셀 불러오기').isDisabled());
  assert(await button('가상활동자1 수정').isDisabled());
  failure=false;
  await scope.selectOption({label:'1구역'});
  await page.locator('.regional-query-message').filter({hasText:/^$/}).waitFor({state:'attached'});
  await button('가상활동자1 수정').click();
  await page.getByRole('dialog').waitFor();
  await button('취소').click();
  // 범위를 바꿔 날짜 오류를 해소하면 다시 조회할 수 있어야 한다.
  await button('기간 조회').click();
  const from = page.locator('.regional-filters input[aria-label="시작일"]'), to = page.locator('.regional-filters input[aria-label="종료일"]');
  await from.fill('2090-01-10');
  assert(await from.evaluate(field=>field.validity.customError));
  await to.fill('2090-01-11');
  assert(await from.evaluate(field=>field.validity.valid));
  const applied = page.waitForRequest(req=>req.url().includes('from=2090-01-10') && req.url().includes('to=2090-01-11'));
  await button('조회').click();
  await applied;
  await to.fill('2090-01-09');
  assert(await to.evaluate(field=>field.validity.customError));
  await button('금주').click();
  assert(await from.evaluate(field=>field.validity.valid));
  assert(await to.evaluate(field=>field.validity.valid));
  // 기간을 바꾸면 사라진 장소와 시간대가 엑셀 주소에도 남지 않아야 한다.
  await open('diagnostics');
  await page.getByText('장소·시간대',{exact:true}).first().click();
  const options=page.locator('.diagnostic-activity-filters select');
  await options.last().selectOption({label:'가상장소A'});
  await options.nth(2).selectOption('11');
  nextPeriod=true;
  await button('이전 기간').click();
  await options.last().locator('option').filter({hasText:'가상장소B'}).waitFor({state:'attached'});
  assert.equal(await options.last().inputValue(),'');
  assert.equal(await options.nth(2).inputValue(),'');
  const request=page.waitForRequest(req=>req.url().includes('/diagnostics/export/summary.xlsx'));
  await button('진단 엑셀').click();
  const params=new URL((await request).url()).searchParams;
  assert(!params.has('place') && !params.has('hour'));
  failure=true;
  await options.nth(1).selectOption('1');
  await page.locator('.diagnostic-activity .error').first().waitFor();
  assert(await button('진단 엑셀').isDisabled());

  failure=false;
  const venueRetry=page.waitForRequest(req=>req.url().includes('/diagnostics/data/venue?'));
  await button('조회').click();
  await venueRetry;
  // 실패한 조건으로 이전 조회의 구역·직업 표시를 바꾸지 않는다.
  await open('findingStats');
  const filters=page.locator('.finding-filters select');
  await filters.first().selectOption({index:1});
  await filters.last().selectOption('__unclassified__');
  const caption=page.locator('.finding-analysis .detail-scope').filter({hasText:'미입력'});
  await caption.first().waitFor();
  failure=true;
  await filters.first().selectOption({index:2});
  await page.locator('.finding-analysis .error').first().waitFor();
  assert.match(await caption.first().innerText(),/1구역/);
  assert(await button('통계 엑셀').isDisabled());
  await page.close();
}
(async()=>{const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
try{for(const width of [1366,390]) await run(browser,width);assert.deepEqual(errors,[]);console.log('Report filter checks passed.');}finally{await browser.close();}})().catch(e=>{console.error(e.message,errors);process.exitCode=1});
