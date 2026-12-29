// npm run build:spring 후 node test/browser/calling-result-history.cjs. 모든 요청은 가상 응답으로 한정한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { me, respond } = require('./fixtures.cjs');
const dist = path.join(__dirname, '../../dist-spring');
const origin = 'https://react.test', base = '/api/programs/callingAssign';

async function run(browser, width, height, mobile) {
  const errors = [], writes = [];
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', serviceWorkers: 'block' });
  page.setDefaultTimeout(20000);
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  page.on('pageerror', error => errors.push(error.message));
  const sample = respond(base + '/assignments', new URLSearchParams(), {}).items[0];
  const first = { ...sample, roundRevisions: {}, roundAttemptCounts: {} };
  const remarks = ['상세 조회 비고', '가상비고'.repeat(60), '마지막 줄'].join('\n');
  const row = { ...first, id: '2', targetName: '가상재통화', callStatus: '2차', callResult: '부재',
    rounds: [{ ...first.rounds[0], assignedAt: '2026-12-01T00:00:00Z' },
      { ...first.rounds[0], code: '2', label: '2차', callerEmployeeId: '2', callerName: '가상담당' }],
    roundResults: { 1: { id: '21', roundCode: '1', roundLabel: '1차', rowVersion: '1', date: '2026-12-01',
      time: '10:15', result: '부재', caller: '가상콜러', notes: '이전 통화 메모' } },
    roundRevisions: { 1: 'prior' }, roundAttemptCounts: { 1: 1 }, attemptCount: 1 };
  let writable = true;
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, args = url.searchParams;
    if (url.origin !== origin || p.startsWith('/api/programs/callingDistribute/')) {
      errors.push(p); return route.abort();
    }
    if (req.method() === 'POST' && p === base + '/items/with-results' && writable) {
      assert.equal(req.headers()['x-csrf-token'], 'fixture');
      const { items } = req.postDataJSON();
      assert.equal(items.length, 1);
      const [item] = items;
      assert.equal(item.id, row.id);
      assert.equal(item.rowVersion, row.rowVersion);
      assert.equal(item.attempts.length, 1);
      const [attempt] = item.attempts;
      assert.equal(attempt.roundCode, '2');
      assert.equal(attempt.action, ['create', 'edit', 'reset'][writes.length]);
      if (attempt.action === 'reset') {
        assert.equal(attempt.revision, 'edited');
        delete row.roundRevisions[2]; delete row.roundResults[2]; delete row.roundAttemptCounts[2];
        row.attemptCount = 1; row.callResult = '부재';
      } else {
        const creating = attempt.action === 'create';
        if (creating) assert.match(attempt.requestId, /^[0-9a-f-]{36}$/i);
        else assert.deepEqual([attempt.callingId, attempt.callingVersion], ['22', '3']);
        assert.deepEqual([attempt.date, attempt.caller, attempt.time], ['2026-12-23', '가상담당', '17:00']);
        assert.deepEqual([attempt.result, attempt.notes], creating ? ['재콜링 요청', '입력 메모'] : ['거절', '수정 메모']);
        row.roundResults[2] = { ...attempt, id: '22', roundLabel: '2차', rowVersion: creating ? '3' : '4' };
        row.roundRevisions[2] = creating ? 'created' : 'edited';
        row.roundAttemptCounts[2] = 1; row.attemptCount = 2; row.callResult = attempt.result;
      }
      row.rowVersion++;
      writes.push(attempt.action);
      return route.fulfill({ json: { saved: 1 } });
    }
    if (req.method() !== 'GET') { errors.push(req.method() + ' ' + p); return route.abort(); }
    if (p === '/api/auth/me') return route.fulfill({ json: me });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'fixture' } });
    if (p === base + '/options') return route.fulfill({ json: { ...respond(p, args, {}), canRecordAttempts: writable } });
    if (p === base + '/assignments/defaults') return route.fulfill({ json: { configured: true, members: [] } });
    if (p === base + '/assignments') return route.fulfill({ json: { items: [first, row], total: 2 } });
    if (p === base + '/assignments/history') return route.fulfill({ json: [
      { merged: true, callerName: '가상원본', assignedAt: '2026-12-18T03:00:00Z', endedAt: '2026-12-19T03:00:00Z', nextCaller: '가상미표시' },
      ...respond(p, args, {}),
    ] });
    if (p === base + '/items/1/worksheet') return route.fulfill({ json: { item: first } });
    if (p === base + '/items/2/worksheet') return route.fulfill({ json: { item: {
      ...row, applicationRemarks: remarks, consultTopic: '가상 주제', phoneLast4: '1234'
    } } });
    if (p.startsWith('/api/')) return route.fulfill({ json: respond(p, args, {}) ?? {} });
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });

  const click = locator => mobile ? locator.tap() : locator.click();
  const record = name => page.locator('.ca-history .ca-record').filter({ hasText: name });
  const entry = record(row.targetName), dialog = page.locator('dialog.cd-personal-attempt[open]');
  const action = name => entry.getByRole('button', { name, exact: true });
  const notes = dialog.locator('.calling-sheet-attempt-notes');
  const remark = dialog.locator('details.cd-remarks'), prior = dialog.locator('details.cd-history');
  const content = remark.locator('div'), priorNote = prior.getByText('이전 통화 메모', { exact: true });
  async function checkLayout() {
    const panes = await dialog.evaluate(el => {
      const box = selector => {
        const node = el.querySelector(selector);
        const { left, top, right, bottom } = node.getBoundingClientRect();
        return { left, top, right, bottom, scroll: node.scrollTop, overflow: node.scrollWidth - node.clientWidth };
      };
      return [box('.calling-sheet-attempt-prior'), box('.cd-result-field'), box('.calling-sheet-attempt-actions'),
        box('.cd-info'), box('h3'), box('.cd-remarks'), box('.cd-history'),
        ...['.cd-attempt-entry', '.cd-section-title'].filter(selector => el.querySelector(selector)).map(box)];
    });
    const [info, result, actions, values, title, remarks, calls, entry, heading] = panes;
    assert.ok(panes.every(p => p.overflow <= 1 && p.left >= -1 && p.right <= width + 1), JSON.stringify(panes));
    assert.ok(actions.top > 0 && actions.bottom <= height + 1, '저장·닫기 버튼은 스크롤 밖에 유지');
    const aligned = (a, b) => Math.abs(a - b) < 1;
    assert.ok([values, remarks, calls].every(box => aligned(box.left, title.left)), '제목·정보·비고·통화 이력 시작선 일치');
    if (mobile) {
      assert.ok(info.bottom <= result.top + 1 && aligned(info.left, result.left), '모바일은 대상자 다음에 입력하는 한 열 양식');
      assert.ok(await dialog.locator('.calling-sheet-attempt-prior > .cd-manpik').count(), '이전 양식의 정보 아래 도구 모음');
      assert.equal(await dialog.locator('.cd-attempt-head, .cd-attempt-entry').count(), 0);
      return;
    }
    assert.ok(actions.bottom - actions.top < 80, '저장·다음·닫기 한 줄 배치');
    assert.ok(info.right <= entry.left + 1 && aligned(info.top, entry.top), '대상자와 입력 영역 가로 배치');
    assert.ok(entry.bottom <= actions.top + 1 && info.bottom <= actions.top + 1, '긴 내용이 작업 버튼을 가리지 않음');
    const pad = values.left - info.left;
    assert.ok(pad >= 16 && aligned(pad, result.left - entry.left - 1), '양쪽 내부 여백 일치');
    assert.ok(aligned(heading.top - info.top + info.scroll, result.top - entry.top + entry.scroll), '양쪽 제목 높이 일치');
  }
  async function checkExpanded(showRemarks, showPrior) {
    assert.equal(await remark.evaluate(el => el.open), showRemarks);
    assert.equal(await prior.evaluate(el => el.open), showPrior);
    assert.equal(await content.isVisible(), showRemarks);
    assert.equal(await priorNote.isVisible(), showPrior);
  }
  async function open(label) {
    await click(action(label));
    await dialog.waitFor();
    assert.match(await dialog.locator('h3').innerText(), /가상재통화 · 2차 결과/);
    const info = await dialog.locator('.cd-info').innerText();
    for (const text of ['1구역', '1234', '가상활동자', '가상동', '가상역', '가상 주제', '부재']) {
      assert.ok(info.includes(text), text);
    }
    assert.ok(!info.includes('상세 조회 비고'));
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '팝업 가로 넘침');
    assert.equal(await remark.locator('summary').innerText(), '비고');
    assert.equal(await prior.locator('summary').innerText(), '이전 통화 1건');
    await checkExpanded(false, false);
    await checkLayout();
  }
  async function save(result, memo, next = false) {
    await click(dialog.getByRole('combobox', { name: /콜링 결과/ }));
    await click(page.getByRole('option', { name: result, exact: true }));
    await notes.fill(memo);
    await click(remark.locator('summary'));
    await checkExpanded(true, false);
    assert.equal(await content.innerText(), remarks);
    await click(prior.locator('summary'));
    await checkExpanded(true, true);
    await checkLayout();
    for (const area of [content, dialog]) {
      assert.ok(await area.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '긴 비고를 펼친 뒤 가로 넘침');
    }
    await click(remark.locator('summary'));
    await checkExpanded(false, true);
    await click(prior.locator('summary'));
    await checkExpanded(false, false);
    assert.equal(await notes.inputValue(), memo);
    assert.equal(await dialog.getByRole('combobox', { name: /콜링 결과/ }).innerText(), result);
    await click(dialog.getByRole('button', { name: next ? '저장 후 다음' : '결과 저장', exact: true }));
    if (next) {
      await dialog.locator('h3').filter({ hasText: first.targetName }).waitFor();
      assert.equal(await notes.inputValue(), '');
      assert.equal(await remark.count(), 0);
      assert.equal(await prior.count(), 0);
      await click(dialog.getByRole('button', { name: '닫기', exact: true }));
    }
    await dialog.waitFor({ state: 'hidden' });
    await entry.locator('.cd-row-main small').filter({ hasText: result }).waitFor();
  }

  await page.goto(origin + '/#/callingAssign');
  await click(page.getByRole('button', { name: '배분 내역', exact: true }));
  await click(action(row.targetName + ' 2차 배분 이력'));
  const log = page.getByRole('dialog', { name: row.targetName + ' · 2차 배분 이력' });
  await log.getByText('현재 배분', { exact: true }).waitFor();
  await log.getByText('변경', { exact: true }).waitFor();
  await log.getByText('취소', { exact: true }).waitFor();
  const archived = log.getByRole('listitem').filter({ hasText: '이전 시트' });
  assert.equal((await archived.innerText()).replace(/\s+/g, ''), '이전시트가상원본배분2026-12-1812:00:00');
  if (height > 480) await page.waitForFunction(() => document.querySelector('.ca-log-list')?.closest('dialog').clientHeight >= 200);
  const bounds = async () => {
    const box = await log.boundingBox();
    assert.ok(box.width <= 420 && box.height <= 420 && box.x >= 0 && box.y >= 0
      && box.x + box.width <= width && box.y + box.height <= height, JSON.stringify(box));
    assert.ok(await log.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    return box;
  };
  const initial = await bounds();
  if (process.env.CALLING_SHOTS) await page.screenshot({ path: path.join(process.env.CALLING_SHOTS, 'assignment-log-' + width + '.png') });
  if (width === 1366 || width === 390) {
    const bar = await log.locator('.calling-history-head').boundingBox();
    const x = bar.x + 40, y = bar.y + bar.height / 2, dy = initial.y > height / 3 ? -70 : 70;
    if (mobile) {
      const session = await page.context().newCDPSession(page);
      const touch = (type, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x, y }] : [] });
      await touch('touchStart', y);
      await touch('touchMove', y + dy);
      await touch('touchEnd');
      await session.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + dy, { steps: 4 });
      await page.mouse.up();
    }
    assert.equal(await log.getAttribute('data-popover-placement'), 'manual');
    assert.ok(Math.abs((await bounds()).y - initial.y) > 30, '배분 이력 제목을 끌어 창 이동');
  }
  await click(log.getByRole('button', { name: '닫기' }));
  await log.waitFor({ state: 'hidden' });
  await click(record(first.targetName).getByRole('button', { name: '결과 입력', exact: true }));
  await dialog.waitFor();
  assert.equal(await remark.count(), 0);
  assert.equal(await prior.count(), 0);
  await click(dialog.getByRole('button', { name: '닫기', exact: true }));
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(writes, []);

  await open('결과 입력');
  assert.equal(await dialog.getByRole('combobox', { name: /콜링 결과/ }).innerText(), mobile ? '' : '결과를 선택하세요');
  await click(dialog.getByRole('combobox', { name: /콜링 결과/ }));
  await click(page.getByRole('option', { name: '만픽', exact: true }));
  await dialog.locator('.calling-detail-fields').waitFor();
  await checkLayout();
  await dialog.getByLabel('콜링 시 (24시간제)', { exact: true }).fill('17');
  await save('재콜링 요청', '입력 메모', true);
  await open('결과 수정');
  assert.equal(await notes.inputValue(), '입력 메모');
  await save('거절', '수정 메모');
  await open('결과 수정');
  assert.equal(await notes.inputValue(), '수정 메모');
  page.once('dialog', confirm => confirm.accept());
  await click(dialog.getByRole('button', { name: /초기화/ }));
  await dialog.waitFor({ state: 'hidden' });
  await action('결과 입력').waitFor();
  assert.deepEqual(writes, ['create', 'edit', 'reset']);

  writable = false;
  await page.reload();
  await click(page.getByRole('button', { name: '배분 내역', exact: true }));
  await entry.waitFor();
  assert.equal(await entry.getByRole('button', { name: /결과 (입력|수정)/ }).count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width, height, '배분 내역 대상자 정보, 비고와 이전 통화 독립 접기, 결과 등록·수정·초기화, 권한 검사 통과');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const [width, height] of [[1104, 574], [1366, 900], [768, 1024]]) await run(browser, width, height, false);
    for (const [width, height] of [[390, 844], [844, 390], [320, 568], [640, 360]]) await run(browser, width, height, true);
  }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
