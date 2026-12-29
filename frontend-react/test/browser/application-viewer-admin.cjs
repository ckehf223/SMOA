// npm run build:spring 후 node test/browser/application-viewer-admin.cjs. 모든 요청과 클립보드는 가상 환경 안에서만 처리한다.
const assert = require('node:assert/strict');
const { randomUUID, randomInt } = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { me, respond } = require('./fixtures.cjs');
const origin = 'https://react.test', dist = path.join(__dirname, '../../dist-spring');
const settings = '/api/admin/application-viewer', address = origin + '/applications';
const base = '/api/programs/yeobeakApplications';

async function run(browser, width, admin, telegramVisible = true) {
  const mobile = width < 761, height = mobile ? 760 : 900;
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(text) {
        if (window.denyCopy) throw new DOMException('가상 복사 거부', 'NotAllowedError');
        window.copied = text;
      },
    } });
  });
  const errors = [], writes = [];
  const phone = '000' + String(randomInt(1e8)).padStart(8, '0');
  const row = { applicationId: randomUUID(), name: '가상신청자', phoneLast4: phone.slice(-4),
    submittedAt: '2026-12-23T03:00:00Z', referral: '가상추천인', location: '가상역', districtName: '1구역', assigned: true };
  const detail = { ...row, phone, gender: '여', age: '25', residence: '가상동', plans: { selected: ['여행'], other: '별도 계획' },
    notes: '가상 비고\n두 번째 줄', availability: '평일 오후', personId: randomUUID() };
  const csrf = randomUUID();
  const menus = me.menus.filter(menu => telegramVisible || menu.programId !== 'telegramSettings');
  const canManageBot = admin && telegramVisible;
  const botPath = '/api/admin/after-telegram', botReads = [];
  let enabled = false, reads = 0, accountReads = 0;
  const grants = [], resetIds = [], members = [
    { employeeId: '88', name: '가상인도자', username: '가상인도자#88', district: '가상1구역', group: '1반', changed: true, enabled: false },
    { employeeId: '89', name: '가상인도자', username: '가상인도자#89', district: '가상2구역', group: '2반', changed: true, enabled: false },
  ];
  page.on('pageerror', error => errors.push(error.name));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const deny = () => { errors.push('허용하지 않은 요청 또는 형식'); return route.abort(); };
    if (url.origin !== origin || req.url().includes(phone)) return deny();
    if (p === settings + '/members' && admin && req.method() === 'GET') return route.fulfill({ json: members });
    if (p.startsWith(settings + '/members/')) {
      if (!admin || req.method() !== 'PUT' || req.headers()['x-csrf-token'] !== csrf || url.search) return deny();
      const member = members.find(m => p === settings + '/members/' + m.employeeId);
      const body = req.postDataJSON();
      if (!member || Object.keys(body).length !== 1 || body.enabled !== !member.enabled) return deny();
      if (member.employeeId === '88') return route.fulfill({ status: 503, json: { message: '가상 저장 실패' } });
      member.enabled = body.enabled;
      grants.push([member.employeeId, member.enabled]);
      return route.fulfill({ status: 200, body: '' });
    }
    if (p === settings + '/reset') {
      if (!admin || req.method() !== 'PUT' || req.headers()['x-csrf-token'] !== csrf || req.postDataJSON().employeeId !== '89') return deny();
      resetIds.push(req.postDataJSON().employeeId);
      members[1].changed = false;
      return route.fulfill({ status: 200, body: '' });
    }
    if (p === settings) {
      if (!admin || url.search) return deny();
      if (req.method() === 'GET') reads++;
      else if (req.method() === 'PUT') {
        const body = req.postDataJSON();
        if (req.headers()['x-csrf-token'] !== csrf || writes.length > 2) return deny();
        if (Object.keys(body).length !== 1 || body.enabled !== !enabled) return deny();
        enabled = body.enabled;
        writes.push(enabled);
      } else return deny();
      return route.fulfill({ json: { enabled } });
    }
    if (p === '/api/auth/samdong' && req.method() === 'POST') {
      if (req.headers()['x-csrf-token'] !== csrf || req.postDataJSON().action !== 'status') return deny();
      accountReads++;
      return route.fulfill({ json: { linked: false } });
    }
    if (req.method() !== 'GET') return deny();
    if (p === botPath || p === botPath + '/preview') {
      if (!canManageBot) return deny();
      botReads.push(p);
      if (p === botPath) return route.fulfill({ json: { available: true, name: '가상 알림봇', username: 'fixture_bot',
        today: '2026-12-23', sendTime: '22:00', commentLimit: 3, userId: '1', version: 'fixture' } });
      if (url.searchParams.get('day') !== '2026-12-23' || url.searchParams.get('commentLimit') !== '3') return deny();
      return route.fulfill({ json: { day: '2026-12-23', people: 1, text: '가상 사후 미리보기' } });
    }
    if (p === '/api/auth/me') return route.fulfill({ json: { ...me, menus, admin } });
    if (p === '/api/auth/csrf') return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: csrf } });
    if (p === base + '/page') return route.fulfill({ json: { items: [row], total: 1, page: 1, size: 25 } });
    if (p === base + '/items/' + row.applicationId) return route.fulfill({ json: detail });
    if (p === base + '/items/' + row.applicationId + '/management') return route.fulfill({ json: { applied: true, canApply: false } });
    if (p.startsWith('/api/')) return route.fulfill({ json: respond(p, url.searchParams) ?? {} });
    const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });

  const click = locator => mobile ? locator.tap() : locator.click();
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  async function checkBounds(dialog) {
    const box = await dialog.boundingBox();
    assert.ok(box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
      JSON.stringify(box));
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '팝업의 가로 넘침');
  }

  await page.goto(origin + '/#/settings');
  const panel = page.locator('#main .program-page[data-program-id="settings"]');
  const tab = name => panel.getByRole('tab', { name, exact: true }).or(button(panel, name));
  const general = tab('일반 설정'), sharing = tab('신청서 공유'), telegram = tab('텔레그램 연동');
  const checkWidth = async () => {
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '설정 화면 가로 넘침');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '문서 가로 넘침');
  };
  await panel.getByRole('heading', { name: '기간 집계 설정' }).waitFor();
  assert.equal(await page.locator('#sidebar a[data-program-id="telegramSettings"]').count(), 0);
  assert.equal(reads, 0);
  assert.deepEqual(botReads, []);
  assert.equal(await telegram.count(), canManageBot ? 1 : 0);
  assert.equal(await sharing.count(), admin ? 1 : 0);
  if (admin) {
    await general.waitFor();
    await click(sharing);
    await panel.getByText('공유 꺼짐').waitFor();
    await panel.getByText(/상세 조회와 텍스트 복사 시 전체 연락처/).waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await checkWidth();
    assert.equal(await panel.getByRole('link', { name: address }).getAttribute('href'), address);
    await click(button(panel, '주소 복사'));
    await panel.getByText('열람 주소를 복사했습니다.').waitFor();
    assert.equal(await page.evaluate(() => window.copied), address);
    assert.equal(await panel.locator('input[type=password]').count(), 0);
    await panel.getByText(/오늘 기준 3지역/).waitFor();
    await panel.getByLabel('인도자 검색').waitFor();
    const access = id => button(panel, '가상인도자#' + id + ' 신청서 공유');
    const only = panel.getByLabel('허용만 보기');
    await panel.getByText('허용 0명 / 전체 2명').waitFor();
    assert.equal(await access(89).textContent(), 'X');
    await click(access(88));
    await panel.getByText('가상 저장 실패').waitFor();
    assert.equal(await access(88).getAttribute('aria-pressed'), 'false');
    await click(access(89));
    await panel.getByText('허용 1명 / 전체 2명').waitFor();
    assert.equal(await access(89).getAttribute('aria-pressed'), 'true');
    assert.equal(await access(89).textContent(), 'O');
    await click(only);
    assert.equal(await access(88).count(), 0);
    await click(only);
    assert.equal(writes.length, 0);
    await click(button(panel, '공유 시작'));
    await panel.getByText('공유를 시작했습니다.').waitFor();
    await panel.getByText('공유 중', { exact: true }).waitFor();
    assert.equal(await panel.locator('input[type=password]').count(), 0);
    await checkWidth();
    await access(89).scrollIntoViewIfNeeded();
    assert.equal(await access(89).textContent(), 'O');
    assert.equal(await access(88).textContent(), 'X');
    assert.ok(await panel.locator('.ya-member-list').evaluate(el => el.scrollWidth <= el.clientWidth + 1), '명부 가로 넘침');
    const grantBox = await access(89).boundingBox(), resetBox = await button(panel, '가상인도자#89 비밀번호 초기화').boundingBox();
    assert.ok(grantBox.x + grantBox.width < resetBox.x && Math.abs(grantBox.y - resetBox.y) < 2);
    if (mobile) assert.ok(grantBox.width >= 44 && grantBox.height >= 44);
    if (process.env.VIEWER_SHOTS) await page.screenshot({ path: path.join(process.env.VIEWER_SHOTS, 'settings-' + width + '.png') });
    await panel.getByLabel('인도자 검색').fill('가상2구역');
    assert.equal(await panel.getByText('가상인도자#88').count(), 0);
    page.once('dialog', dialog => dialog.accept());
    await click(button(panel, '가상인도자#89 비밀번호 초기화'));
    await panel.getByText('초기 상태', { exact: true }).waitFor();
    assert.deepEqual(resetIds, ['89']);
    assert.equal(await access(89).textContent(), 'O');
    await panel.getByLabel('인도자 검색').fill('');
    await panel.getByText('변경 완료', { exact: true }).waitFor();
    await checkWidth();
    page.once('dialog', dialog => dialog.accept());
    await click(button(panel, '공유 중지'));
    await panel.getByText('공유를 중지했습니다.').waitFor();
    assert.deepEqual(writes, [true, false]);
    assert.equal(await access(89).textContent(), 'O');
    await click(access(89));
    await panel.getByText('허용 0명 / 전체 2명').waitFor();
    assert.equal(await access(89).textContent(), 'X');
    assert.deepEqual(grants, [['89', true], ['89', false]]);
    await panel.getByLabel('인도자 검색').waitFor();
    assert.equal(await panel.locator('input[type=password]').count(), 0);
    assert.equal(await button(panel, '공유 중지').count(), 0);
    assert.deepEqual(botReads, []);
    if (canManageBot) {
      await click(telegram);
      await panel.getByText('가상 알림봇 · @fixture_bot').waitFor();
      await panel.getByText('가상 사후 미리보기').waitFor();
      assert.equal(await panel.getByLabel(/매일 발송 시간/).inputValue(), '22:00');
      assert.equal(await panel.getByLabel('랜덤 사후 최대 인원').inputValue(), '3');
      await checkWidth();
    }
    await click(general);
    await panel.getByRole('heading', { name: '기간 집계 설정' }).waitFor();
  }
  assert.deepEqual(botReads, canManageBot ? [botPath, botPath + '/preview'] : []);
  assert.equal(page.url(), origin + '/');

  // 내 계정에서 사용하는 삼동이 연결은 관리자 봇 설정과 독립적이다.
  if (mobile) {
    await click(button(page, '메뉴 열기'));
    await click(page.locator('.sidebar-account summary'));
  }
  await click(page.locator('#samdong-account'));
  const account = page.getByRole('dialog', { name: '내 텔레그램 연동' });
  await button(account, '텔레그램 연결하기').waitFor();
  await click(button(account, '닫기'));
  await account.waitFor({ state: 'hidden' });
  assert.equal(accountReads, 1);

  if (mobile) await click(button(page, '메뉴 열기'));
  await page.locator('#program-find').fill('신청서');
  await click(page.locator('#sidebar a[data-program-id="yeobeakApplications"]'));
  const entry = page.getByRole('button', { name: /^가상신청자 신청서 보기/ });
  await entry.waitFor();
  assert.equal(await button(page, '공유 설정').count(), 0);
  await click(entry);
  const dialog = page.getByRole('dialog', { name: row.name + ' 신청서' });
  await click(button(dialog, '텍스트 복사'));
  await button(dialog, '복사 완료').waitFor();
  await checkBounds(dialog);
  const copied = await page.evaluate(() => window.copied);
  for (const field of [row.name, row.referral, phone, detail.notes, detail.residence, detail.availability, detail.plans.other]) {
    assert.ok(copied.includes(field), '복사 항목 누락');
  }
  assert.ok(!copied.includes(row.applicationId) && !copied.includes(detail.personId), '내부 ID 노출');
  await page.evaluate(() => { window.denyCopy = true; });
  await click(dialog.getByRole('button', { name: /^(복사 완료|텍스트 복사)$/ }));
  const area = dialog.getByLabel('신청서 텍스트');
  await area.waitFor();
  assert.ok(await area.evaluate(el => el.readOnly && !el.selectionStart && el.selectionEnd === el.value.length),
    '직접 복사 입력란 전체 선택');
  assert.ok(await area.inputValue() === copied, '직접 복사와 자동 복사 내용 일치');
  await checkBounds(dialog);
  await click(button(dialog, '닫기'));
  await dialog.waitFor({ state: 'hidden' });
  const saved = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]));
  assert.ok(![phone, ...members.map(m => m.username)].some(value => saved.includes(value)), '명부 또는 연락처 저장');
  assert.equal(reads, admin ? 1 : 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('설정·신청서', width, !admin ? '일반 계정' : canManageBot ? '관리자' : '봇 메뉴 없는 관리자',
    '전체·개인별 공유와 초기화, 텔레그램 권한, 개인 연동, 상세 복사·수동 선택 확인');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const width of [1366, 390, 320]) await Promise.all([true, false].map(admin => run(browser, width, admin)));
    await run(browser, 1366, true, false);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
