// npm run build:spring 후 실행. 가상 자료만 사용하며 외부 요청을 허용하지 않는다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring'), origin = 'https://react.test';

async function run(browser, width, height) {
  const mobile = width < 800, errors = [], writes = [];
  const page = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', isMobile: mobile,
    hasTouch: mobile, colorScheme: width === 390 ? 'dark' : 'light' });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  let order = {revision: 'default', keys: []}, conflict = false, writable = true;
  const views = ['자주 쓰는 보기','다음 보기','가상 이름'.repeat(10)].map((label,i) => ({
    key:'custom-'+i, label, custom:true, saved:{query:{q:'가상'},columns:{},member:null},
    columnLayout:['targetName','foundDate'], columnLayoutVersion:2,
  }));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'PUT' && /\/(callingAssign|callingSheetNotion)\/notion\/view-order$/.test(p)) {
      const body = req.postDataJSON();
      assert.equal(req.headers()['x-csrf-token'], 't');
      assert.deepEqual(Object.keys(body).sort(), ['keys','revision']);
      assert.equal(body.revision,order.revision);
      assert.equal(new Set(body.keys).size,body.keys.length);
      writes.push(p);
      if (conflict) {
        conflict = false;
        order = { revision: 'reloaded', keys: ['new','all'] };
        return route.fulfill({ status:409, json:{message:'최신 순서를 확인해 주세요.'} });
      }
      order = { revision:String(writes.length), keys:body.keys };
      return route.fulfill({json:order});
    }
    if (req.method() !== 'GET') { errors.push(p); return route.abort(); }
    if (p.endsWith('/notion/view-order')) return route.fulfill({json:order});
    if (p.endsWith('/notion/views')) return route.fulfill({json:{revision:'original',writable,views}});
    if (p.startsWith('/api/')) return route.fulfill({json:respond(p,url.searchParams,{}) ?? {}});
    const file = path.join(dist,p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({path:file}) : route.fulfill({status:404});
  });
  const shot = async name => {
    if (process.env.CALLING_SHOTS) {
      fs.mkdirSync(process.env.CALLING_SHOTS,{recursive:true});
      await page.screenshot({path:path.join(process.env.CALLING_SHOTS,name+'-'+width+'.png')});
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1),name);
    assert.ok(await page.locator('dialog[open]').evaluateAll(items=>items.every(item=>item.scrollWidth <= item.clientWidth+1)),name);
  };
  const click = el => mobile ? el.tap() : el.click();
  const button = name => page.getByRole('button',{name,exact:true});
  const tabs = page.getByRole('tablist',{name:'빠른 조회'}).getByRole('tab');
  const check = async (index,label) => {
    await tabs.nth(index).filter({hasText:label}).waitFor();
    assert.equal(await tabs.nth(index).textContent(),label);
  };
  const open = async (entry = '보기 목록') => {
    await click(button(entry));
    await click(button('보기 순서 변경'));
    await page.getByLabel('이동할 보기').waitFor();
  };
  const menu = async id => {
    await page.evaluate(id=>document.querySelector('#nav [data-program-id="'+id+'"]').click(),id);
    await page.locator('#main [data-program-id="'+id+'"] .calling-sheet-view-tabs').waitFor();
  };
  try {
    await page.goto(origin+'/#/callingSheetNotion');
    await check(0,'콜링시트');
    const initial = await tabs.allTextContents();
    await click(button('보기 목록'));
    await click(button(views[0].label));
    await page.getByRole('searchbox',{name:'데이터베이스 검색'}).waitFor();
    await open();
    assert.equal(await page.getByLabel('이동할 보기').inputValue(),views[0].key);
    await page.getByLabel('이동할 위치').selectOption('0');
    await shot('move');
    await click(button('이동'));
    await check(0, views[0].label);
    assert.equal(await tabs.first().getAttribute('aria-selected'),'true');
    assert.equal(await page.getByRole('searchbox',{name:'데이터베이스 검색'}).inputValue(),'가상');
    await page.reload();
    await check(0, views[0].label);
    await shot('first');
    await menu('callingAssign');
    await check(0,views[0].label);
    await open('보기 설정');
    await page.getByLabel('이동할 보기').selectOption(views[1].key);
    await page.getByLabel('이동할 위치').selectOption('1');
    await click(button('이동'));
    await check(1,views[1].label);
    await menu('callingSheetNotion');
    await check(1,views[1].label);
    if (!mobile) {
      await tabs.first().dragTo(tabs.nth(2),{targetPosition:{x:10,y:15}});
      await check(1,views[0].label);
      assert.equal(await tabs.nth(1).getAttribute('aria-selected'),'true');
      await tabs.nth(1).press('Alt+Shift+ArrowLeft');
      await check(0,views[0].label);
    }
    const before = writes.length;
    await open();
    await page.getByLabel('이동할 보기').selectOption(views[2].key);
    await shot('long-name');
    await click(button('취소'));
    assert.equal(writes.length,before);
    await open();
    await click(button('기본 순서로'));
    await click(button('되돌리기'));
    await check(0,'콜링시트');
    assert.deepEqual(await tabs.allTextContents(),initial);
    assert.deepEqual(order.keys,[]);
    conflict = true;
    await open();
    await page.getByLabel('이동할 위치').selectOption('0');
    await click(button('이동'));
    await page.getByText('최신 순서를 확인해 주세요.').waitFor();
    await click(button('취소'));
    await check(0,'신규건');
    writable = false;
    await page.reload();
    await check(0,'신규건');
    const count = writes.length;
    assert.equal(await tabs.first().getAttribute('draggable'),'false');
    await tabs.first().press('Alt+Shift+ArrowRight');
    await click(button('보기 목록'));
    assert.equal(await button('보기 순서 변경').count(),0);
    await click(button('닫기'));
    await click(button('보기 설정'));
    assert.equal(await button('보기 순서 변경').count(),0);
    await click(button('닫기'));
    assert.equal(writes.length,count);
    assert.deepEqual(errors,[]);
    console.log(width,height,'순서 저장·메뉴 전환·필터 보존·복원·충돌 통과');
  } catch (error) {
    console.error(width,errors,await tabs.allTextContents());
    await shot('failure');
    throw error;
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    const results = await Promise.allSettled([[320,568],[390,844],[740,360],[1366,900]].map(size=>run(browser,...size)));
    for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode=1; }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
