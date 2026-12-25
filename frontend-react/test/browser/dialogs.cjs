// 메뉴마다 보이는 단추를 차례로 눌러 창이 열리는지, 저장이 조회 전용 안내로 끝나는지, 쓰기 요청이 나가지 않는지 확인한다.
// node test/browser/dialogs.cjs [메뉴,메뉴] [--width 390]   (React 개발 서버가 켜져 있어야 한다)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const args = process.argv.slice(2), at = args.indexOf('--width'), width = at < 0 ? 390 : Number(args.splice(at, 2)[1]);
const ids = args[0] ? args[0].split(',') : me.menus.map(menu => menu.programId);
const READS = /\/(manpik|context|clean\.xlsx|conversion\.xlsx|callingAssign\/export)$/;
const SAVE = /저장|등록|추가|삭제|확정|반영|적용|배분|초기화|해제|변경|전송|보내기|실행|완료/;

async function check(browser, id) {
  const context = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul', viewport: { width, height: 900 } }), page = await context.newPage();
  // 각 재시도는 최초 화면에서 시작한다. 배분 내역 등 직전 하위 화면이 복원되면 첫 화면 단추가 빠진다.
  await context.addInitScript(() => {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('smoa.react.view.v1:')) sessionStorage.removeItem(key);
  });
  const problems = new Set(), opened = new Set(), blocked = new Set(), silent = new Set(); let clicks = 0;
  page.on('pageerror', error => problems.add('오류: ' + error.message.split('\n')[0]));
  page.on('console', message => { if (['error', 'warning'].includes(message.type()) && !/404|Failed to load resource|File chooser dialog/.test(message.text())) problems.add('콘솔: ' + message.text().split('\n')[0].slice(0, 200)); });
  page.on('dialog', dialog => dialog.accept().catch(() => {}));
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const request = route.request(), url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method()) && !READS.test(url.pathname)) problems.add(`쓰기 요청이 나감: ${request.method()} ${url.pathname}`);
    const body = url.pathname === '/api/auth/me' ? me : respond(url.pathname, url.searchParams, {});
    if (body === undefined && !/export|\.xlsx/.test(url.pathname)) problems.add('가상 응답 없음: ' + url.pathname);
    return route.fulfill({ status: body === undefined ? 404 : 200, json: body ?? { message: '가상 응답 없음' } });
  });
  const load = async () => { await page.goto((process.env.SMOA_REACT_URL || 'http://127.0.0.1:5173') + '/' + id); await page.waitForSelector('.program-page', { timeout: 15000 }); await page.waitForTimeout(500); };
  const buttons = scope => page.evaluate(scope => {
    const root = scope === 'dialog' ? [...document.querySelectorAll('dialog[open]')].at(-1) : document.querySelector('main'); if (!root) return [];
    const seen = new Map();
    return [...root.querySelectorAll('button, summary')].filter(item => item.checkVisibility() && !item.disabled && !(scope !== 'dialog' && item.closest('dialog'))).flatMap(item => {
      const name = (item.getAttribute('aria-label') || item.innerText).trim().replace(/\s+/g, ' '), key = name.replace(/\d+/g, '#') + item.className, count = seen.get(key) ?? 0; seen.set(key, count + 1);
      if (count) return []; const mark = 'probe-' + Math.random().toString(36).slice(2); item.dataset.probe = mark; return [{ mark, name, submit: item.type === 'submit' }];
    });
  }, scope);
  const press = async mark => { clicks++; await page.locator(`[data-probe="${mark}"]`).first().click({ timeout: 1200, force: true }).catch(() => {}); await page.waitForTimeout(140); };
  const state = () => page.evaluate(() => ({ dialog: [...document.querySelectorAll('dialog[open]')].at(-1)?.querySelector('h1,h2,h3,strong')?.textContent.trim() ?? (document.querySelector('dialog[open]') ? '제목 없는 창' : ''), notice: /조회 전용|저장하지 않|저장되지 않/.test([...document.querySelectorAll('.toast, dialog[open], [role=alert], .notice')].map(item => item.innerText).join(' ')), path: location.pathname }));
  const closeAll = async () => { for (let i = 0; i < 4 && (await state()).dialog; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); } return !(await state()).dialog; };
  try {
    await load();
    const names = (await buttons('main')).map(item => item.name);
    for (const name of names) {
      const find = async () => (await buttons('main')).find(item => item.name === name);
      // 앞 단추가 화면을 바꿨으면 처음 상태에서 다시 찾는다.
      let target = await find(); if (!target) { await load(); target = await find(); } if (!target) continue;
      await press(target.mark);
      let now = await state();
      if (now.path !== '/' + id) { await load(); continue; }
      if (now.notice && !now.dialog) blocked.add(name);
      if (now.dialog) {
        opened.add(now.dialog.slice(0, 40));
        for (const item of (await buttons('dialog')).filter(item => (SAVE.test(item.name) && !item.name.startsWith('등록일')) || item.submit).slice(0, 4)) {
          await page.evaluate(() => { for (const input of [...document.querySelectorAll('dialog[open]')].at(-1)?.querySelectorAll('input:not([type=hidden]), textarea, select') ?? []) {
            if (input.disabled || input.readOnly || input.value) continue;
            if (input.tagName === 'SELECT') { const choice = [...input.options].find(option => option.value); if (choice) { input.value = choice.value; input.dispatchEvent(new Event('change', { bubbles: true })); } continue; }
            if (['checkbox', 'radio', 'file'].includes(input.type) || !input.required) continue;
            Object.getOwnPropertyDescriptor(input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(input, input.type === 'number' ? '1' : input.type === 'password' ? 'Test-value-123' : input.type === 'time' ? '13:00' : input.className.includes('date') ? '2026-12-23' : '가상 입력');
            input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
          } });
          if (now.dialog === '대상자 등록' && item.name === '저장') {
            const editor = page.locator('dialog[open]').last();
            await editor.locator('.target-editor-member-button').click({ timeout: 4000 });
            await page.locator('dialog[open]').last().locator('.member-picker-choice[data-member]').first().click({ timeout: 4000 });
            await editor.getByRole('button', { name:'저장', exact:true }).click({ timeout: 4000 });
            await editor.getByText(/저장하거나 전송하지 않았습니다/).waitFor({ timeout: 4000 });
            clicks += 3;
          } else await press(item.mark);
          now = await state();
          if (now.notice) blocked.add(`${opened.size}·${item.name}`); else if (/^(저장|등록|추가|삭제|확정)/.test(item.name)) silent.add(`${[...opened].at(-1)} > ${item.name}`);
          if (!now.dialog) break;
        }
        if (!await closeAll()) await load();
      }
      if (await page.evaluate(() => !document.querySelector('.program-page'))) { problems.add(`'${name}' 뒤 화면이 사라짐`); await load(); }
    }
  } catch (error) { problems.add('중단: ' + error.message.split('\n')[0]); }
  await context.close();
  console.log(`\n[${id}] 누름 ${clicks} · 창 ${opened.size} · 차단 안내 ${blocked.size}` + (opened.size ? '\n  창: ' + [...opened].join(' | ') : '') + (silent.size ? '\n  안내 없이 끝난 저장: ' + [...silent].join(' | ') : '') + [...problems].map(item => '\n  ! ' + item).join(''));
  return problems.size;
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }), queue = [...ids]; let failed = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { for (let id; (id = queue.shift());) if (await check(browser, id)) failed++; }));
  await browser.close();
  console.log(`\n${ids.length - failed}/${ids.length} 메뉴에 문제가 없음 (${width}px)`); process.exitCode = failed ? 1 : 0;
})();
