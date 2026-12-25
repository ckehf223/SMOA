// 콜링 화면의 창과 표를 기존 화면과 같은 순서로 눌러 글자·열 너비·입력 칸 상태를 비교한다. 운영 자료와 서버는 쓰지 않는다.
// node test/browser/calling.cjs [--width 390] [--shots 폴더] [--only 번호,번호]   (npm run build로 만든 dist를 쓴다)
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { respond, me } = require('./fixtures.cjs');
const root = path.join(__dirname, '../../..'), args = process.argv.slice(2), option = name => { const at = args.indexOf(name); return at < 0 ? '' : args[at + 1]; };
const width = Number(option('--width') || 1366), shots = option('--shots');
const types = { '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8', '.html': 'text/html;charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const legacyFile = name => name.startsWith('/assets/design/') ? 'public/assets/' + path.basename(name) : /^\/(assets|pages)\//.test(name) ? 'frontend' + name : 'frontend/index.html';
const button = (text, nth = 0) => ({ role: 'button', text, nth }), choose = (label, value) => ({ label, value }), tab = text => ({ role: 'tab', text });
const HISTORY = button('배분 내역'), ASSIGN = [{ check: 0 }, { check: 1 }, button('선택한 2건 배분'), button('미리보기')];
const scenarios = [
  ['callingDistribute', '내 콜링 전체', []], ['callingDistribute', '내 콜링 미진행', [tab('미진행')]], ['callingDistribute', '내 콜링 완료', [tab('완료')]],
  ['callingDistribute', '내 콜링 입력', [button('가상대상1 1차 결과 입력')]], ['callingDistribute', '내 콜링 입력 만픽', [button('가상대상1 1차 결과 입력'), { role: 'combobox', text: '콜링 결과 · 선택 안 됨' }, { option: '만픽' }]],
  ['callingDistribute', '내 콜링 수정', [button('가상대상2 1차 결과 수정')]], ['callingDistribute', '내 콜링 만픽 문자', [button('만픽 추출', 1)]],
  ['callingAssign', '배분 표', []], ['callingAssign', '배분 휴지통 삭제 단추', [{ check: 0 }]], ['callingAssign', '열 이동', [{ settings: true }, button('열 이동')]],
  ['callingAssign', '배분 미리보기', ASSIGN], ['callingAssign', '배분 일괄 지정', [...ASSIGN, choose('일괄 지정할 콜링자', '1'), button('1건 일괄 적용')]],
  ['callingAssign', '배분 내역', [HISTORY]], ['callingAssign', '내역 전체 선택', [HISTORY, { text: '전체 선택' }]], ['callingAssign', '내역 미완료만', [HISTORY, button('미완료 1건만 선택')]], ['callingAssign', '내역 변경 이력', [HISTORY, choose('배분 상태', 'changed')]],
  ['callingAssign', '배분일 한 건', [HISTORY, button('가상대상1 1차 배분일 수정')]], ['callingAssign', '배분일 여러 건', [HISTORY, { text: '전체 선택' }, button('배분일 수정', -1)]], ['callingAssign', '차수 이력', [HISTORY, button('가상대상2 1차 배분 이력')]], ['callingAssign', '대상자 정보', [HISTORY, button('가상대상2 · 1차')]],
  ['callingAssign', '내역 결과 수정', [HISTORY, button('결과 수정')]], ['callingSheetNotion', '노션 결과 입력', [{ role: 'button', text: /^가상대상1 1차? 결과 입력$/ }]], ['callingSheetNotion', '노션 필터', [button('구역 필터')]], ['callingSheet', '기본 시트 결과 입력', [button('가상대상1 당일콜링 결과 입력')]], ['callingSheet', '기본 시트 열 이동', [{ settings: true }, button('열 이동')]],
  // 아래는 저장을 눌러 React에서 쓰기 요청이 나가지 않고 차단 안내가 보이는지만 본다.
  ['callingAssign', '저장 차단: 배분 확정', [...ASSIGN, button('1건 확정')], true], ['callingAssign', '저장 차단: 배분일', [HISTORY, button('가상대상1 1차 배분일 수정'), { fill: '새 배분일', value: '2026-12-22' }, button('배분일 저장')], true], ['callingAssign', '저장 차단: 배분 취소', [HISTORY, button('배분 취소')], true],
  ['callingDistribute', '저장 차단: 내 결과', [button('가상대상2 1차 결과 수정'), button('결과 저장')], true], ['callingDistribute', '저장 차단: 결과 초기화', [button('가상대상2 1차 결과 수정'), button('결과 초기화')], true], ['callingSheetNotion', '저장 차단: 노션 결과', [button('가상대상1 1차 결과 입력'), { role: 'combobox', text: '콜링 결과 · 선택 안 됨' }, { option: '부재' }, button('결과 저장')], true], ['callingSheet', '저장 차단: 결과 바로 선택', [{ label: '가상대상1 콜링 결과', value: '부재' }], true],
  ['callingSheetNotion', '행 관리', [button('가상대상1 행 관리')]],
  ['callingSheetNotion', '시트 복제', [button('가상대상1 행 관리'), button('복제')]],
  ['callingAssign', '배분 행 관리', [button('가상대상1 행 관리')]],
  ['callingDistribute', '콜링 결과 색상', [button('결과 색상')]],
  ['callingDistribute', '색상 팔레트', [button('결과 색상'), button('부재 색상 변경')]],
  ['callingAssign', '콜링자 선택', [button('+ 콜링자')]],
];
const dist = path.join(root, 'frontend-react/dist'), reactFile = name => { const file = path.join(dist, name); return name !== '/' && fs.existsSync(file) ? file : path.join(dist, 'index.html'); };
async function run(browser, id, steps, legacy, file) {
  const context = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul', viewport: { width, height: 900 } }), page = await context.newPage(), problems = new Set(), writes = [];
  await context.addInitScript(() => { crypto.randomUUID ??= () => '00000000-0000-4000-8000-000000000001'; const team = [{ id: '1', name: '가상활동자1' }, { id: '2', name: '가상활동자2' }]; localStorage.setItem('smoa.calling-distribute.v1.test', JSON.stringify({ me: { id: '1', name: '가상콜러' } })); localStorage.setItem('smoa.calling-assign.v1', JSON.stringify({team})); for (const name of ['calling-sheet', 'calling-sheet-notion']) localStorage.setItem(`smoa.${name}.layout.v1`, 'table'); });
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  page.on('pageerror', error => problems.add(error.message.split('\n')[0]));
  page.on('dialog', dialog => dialog.accept().catch(() => {}));
  const api = route => {
    const request = route.request(), url = new URL(request.url()), name = url.pathname;
    if (request.method() !== 'GET') writes.push(request.method() + ' ' + name);
    // 내 콜링은 배분 내역과 같은 1차 배분 자료를 쓴다.
    const body = name === '/api/auth/me' ? me : name.endsWith('/defaults') ? { configured: true, members: [{ id: '1', name: '가상활동자1' }, { id: '2', name: '가상활동자2' }] } : respond(name === '/api/programs/callingDistribute/worksheet' ? '/api/programs/callingAssign/assignments' : name, url.searchParams, {});
    return route.fulfill({ status: body === undefined ? 404 : 200, json: body ?? { message: '가상 응답 없음' } });
  };
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.host !== (legacy ? 'legacy.test' : 'react.test')) return route.abort();
    if (url.pathname.startsWith('/api/')) return api(route);
    const target = legacy ? path.join(root, legacyFile(url.pathname)) : reactFile(url.pathname);
    return fs.existsSync(target) ? route.fulfill({ body: fs.readFileSync(target), contentType: types[path.extname(target)] || 'application/octet-stream' }) : route.fulfill({ status: 404, body: '' });
  });
  await page.goto(legacy ? 'http://legacy.test/#/' + id : 'http://react.test/' + id);
  await page.waitForSelector('.program-page table tbody tr', { timeout: 15000 }).catch(() => problems.add('표가 열리지 않음'));
  await page.waitForTimeout(450);
  for (const step of steps) {
    const scope = page.locator('dialog[open]').last(), within = await scope.count() ? scope : page.locator('main');
    try {
      if (step.settings) { const summary = page.locator('summary[aria-label="표 보기와 목록 도구"], button[aria-label="보기 설정"]').first(); if (await summary.isVisible().catch(() => false)) await summary.click(); }
      else if (step.check !== undefined) await page.locator('td .calling-sheet-pick').nth(step.check).check({ timeout: 6000 });
      else if (step.fill) { await within.locator('input.smoa-date-text').first().fill(step.value); await page.keyboard.press('Tab'); }
      else if (step.option) await page.getByRole('option', { name: step.option, exact: true }).click({ timeout: 6000 });
      else if (step.label) await within.getByLabel(step.label, { exact: true }).selectOption(step.value, { timeout: 6000 });
      else { const found = step.role ? within.getByRole(step.role, { name: step.text, exact: step.role !== 'tab' && typeof step.text === 'string' }) : within.getByText(step.text, { exact: true }); await found.nth(step.nth ?? 0).click({ timeout: 6000 }); }
    } catch (error) { problems.add('누르지 못함: ' + JSON.stringify(step) + ' ' + error.message.split('\n').slice(0, 12).join(' / ')); break; }
    if (step.text === '만픽 추출') await page.locator('dialog[open] textarea').last().waitFor({ timeout: 6000 });
    await page.waitForTimeout(250);
  }
  const notice = (await page.locator('body').innerText()).includes('저장하거나 전송하지 않았습니다');
  await page.addStyleTag({ content: '.calling-result-native-value,.toast{display:none!important}' });
  await page.waitForTimeout(250);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime < 1500).map(a => a.finished));
  });
  const found = await page.evaluate(() => {
    const scope = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('main'), shown = item => item.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !item.closest('.calling-result-native-value');
    return { text: scope.innerText, controls: [...scope.querySelectorAll('input,select,textarea,button')].filter(item => shown(item) && !(item.type === 'date' && item.closest('.smoa-date-control')?.querySelector('.smoa-date-text'))).map(item => item.matches('.smoa-date-text') ? '날짜 ' + item.value + (item.disabled ? ' 막힘' : '') + (item.readOnly ? ' 읽기' : '') : [item.tagName, (item.getAttribute('aria-label') || item.closest('label')?.querySelector('.field-label')?.textContent || '').replace(/^(가상대상\d \d) /, '$1차 ') || item.textContent.trim().slice(0, 40) || item.type, item.disabled ? '막힘' : '', item.readOnly ? '읽기' : '', item.required ? '필수' : '', ['checkbox', 'radio'].includes(item.type) ? String(item.checked) : item.tagName === 'BUTTON' ? '' : item.value].join(' ')),
      widths: scope.matches('dialog') ? [] : [...scope.querySelectorAll('.cd-table thead th, .calling-sheet-grid thead th')].filter(shown).map(item => `${item.dataset.gridColumnKey} ${Math.round(item.getBoundingClientRect().width)}`), focus: document.activeElement.getAttribute('aria-label') || document.activeElement.tagName, size: scope.matches('dialog') ? Math.round(scope.getBoundingClientRect().width) + '×' + Math.round(scope.getBoundingClientRect().height) : '' };
  });
  if (file) await page.screenshot({ path: file });
  await context.close();
  return { ...found, notice, lines: found.text.split(/[\n\t]+/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean), problems: [...problems], writes };
}
const extra = (left, right) => { const rest = [...right]; return left.filter(line => { const at = rest.indexOf(line); if (at < 0) return true; rest.splice(at, 1); return false; }); };
(async () => {
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }), only = option('--only').split(',').filter(Boolean), queue = scenarios.map(([id, name, steps, save], index) => [id, name, steps, index, save]).filter(item => !only.length || only.includes(String(item[3]))), total = queue.length; let equal = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { for (let item; (item = queue.shift());) {
    if (item[4]) { const now = await run(browser, item[0], item[2], false, shots && path.join(shots, `${width}-${String(item[3]).padStart(2, '0')}-react.png`)); if (now.writes.length || !now.notice || now.problems.length) console.log(`\n[${item[3]} ${item[0]} ${item[1]}]\n  쓰기 요청: ${now.writes.join() || '없음'} · 차단 안내: ${now.notice ? '보임' : '없음'} ${now.problems.join(' | ')}`); else equal++; continue; }
    const [id, name, steps, index] = item, file = side => shots && path.join(shots, `${width}-${String(index).padStart(2, '0')}-${side}.png`), [old, now] = await Promise.all([run(browser, id, steps, true, file('legacy')), run(browser, id, steps, false, file('react'))]), report = [];
    for (const key of ['lines', 'controls', 'widths']) { const missing = extra(old[key], now[key]), added = extra(now[key], old[key]); if (missing.length) report.push(`  기존 ${key}: ` + missing.join(' | ').slice(0, 900)); if (added.length) report.push(`  React ${key}: ` + added.join(' | ').slice(0, 900)); if (!missing.length && !added.length && old[key].join() !== now[key].join()) report.push('  순서 다름: ' + key); }
    if (old.size && old.focus !== now.focus) report.push(`  초점: ${old.focus} → ${now.focus}`);
    if (old.size !== now.size) report.push(`  창 크기: ${old.size} → ${now.size}`);
    if (old.problems.length) report.push('  기존 오류: ' + old.problems.join(' | ')); if (now.problems.length) report.push('  React 오류: ' + now.problems.join(' | '));
    if (report.length) console.log(`\n[${index} ${id} ${name}]\n` + report.join('\n')); else equal++;
  } }));
  await browser.close(); console.log(`\n${equal}/${total} 장면이 맞음 (${width}px)`);
})();
