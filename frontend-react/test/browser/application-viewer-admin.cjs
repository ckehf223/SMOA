// npm run build:spring 후 node test/browser/application-viewer-admin.cjs. 모든 요청과 클립보드는 가상 환경 안에서만 처리한다.
const assert = require('node:assert/strict');
const { randomBytes, randomUUID, randomInt } = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { me, respond } = require('./fixtures.cjs');
const origin = 'https://react.test', dist = path.join(__dirname, '../../dist-spring');
const settings = '/api/admin/application-viewer', address = origin + '/applications.html';
const base = '/api/programs/yeobeakApplications';

async function run(browser, width, admin) {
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
  const errors = [], writes = [], secrets = [randomBytes(12).toString('hex'), randomBytes(12).toString('hex')];
  const phone = '000' + String(randomInt(1e8)).padStart(8, '0');
  const row = { applicationId: randomUUID(), name: '가상신청자', phoneLast4: phone.slice(-4),
    submittedAt: '2026-12-23T03:00:00Z', referral: '가상추천인', location: '가상역', districtName: '1구역', assigned: true };
  const detail = { ...row, phone, gender: '여', age: '25', residence: '가상동', plans: { selected: ['여행'], other: '별도 계획' },
    notes: '가상 비고\n두 번째 줄', availability: '평일 오후', personId: randomUUID() };
  const csrf = randomUUID();
  let enabled = false, reads = 0;
  page.on('pageerror', error => errors.push(error.name));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const deny = () => { errors.push('허용하지 않은 요청 또는 형식'); return route.abort(); };
    if (url.origin !== origin || [...secrets, phone].some(value => req.url().includes(value))) return deny();
    if (p === settings) {
      if (!admin || url.search) return deny();
      if (req.method() === 'GET') reads++;
      else if (req.method() === 'PUT') {
        const body = req.postDataJSON();
        if (req.headers()['x-csrf-token'] !== csrf || writes.length > 2) return deny();
        if (writes.length < 2) {
          if (body.enabled !== true || body.password !== secrets[writes.length] || Object.keys(body).length !== 2) return deny();
        } else if (body.enabled !== false || Object.keys(body).length !== 1) return deny();
        enabled = body.enabled;
        writes.push(enabled);
      } else return deny();
      return route.fulfill({ json: { enabled } });
    }
    if (req.method() !== 'GET') return deny();
    if (p === '/api/auth/me') return route.fulfill({ json: { ...me, admin } });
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

  await page.goto(origin + '/#/yeobeakApplications');
  const entry = page.getByRole('button', { name: /^가상신청자 신청서 보기/ });
  await entry.waitFor();
  const trigger = button(page, '공유 설정');
  if (!admin) {
    assert.equal(await trigger.count(), 0);
  } else {
    await click(trigger);
    const dialog = page.getByRole('dialog', { name: '신청서 공유 설정' });
    await dialog.getByText('공유 꺼짐').waitFor();
    await dialog.getByText(/텍스트 복사 시 전체 연락처/).waitFor();
    await checkBounds(dialog);
    assert.equal(await dialog.getByRole('link').getAttribute('href'), address);
    await click(button(dialog, '주소 복사'));
    await dialog.getByText('열람 주소를 복사했습니다.').waitFor();
    assert.equal(await page.evaluate(() => window.copied), address);
    const inputs = dialog.locator('input[type=password]');
    assert.equal(await inputs.count(), 2);
    const submit = async (password, repeat = password) => {
      await inputs.first().fill(password);
      await inputs.last().fill(repeat);
      await click(button(dialog, enabled ? '비밀번호 변경' : '공유 시작'));
    };
    for (const value of [secrets[0].slice(0, 11), ' ' + secrets[0], '가'.repeat(25)]) {
      await submit(value);
      await dialog.getByRole('alert').filter({ hasText: /앞뒤 공백/ }).waitFor();
    }
    await submit(secrets[0], secrets[1]);
    await dialog.getByText(/두 비밀번호가 일치하지 않습니다/).waitFor();
    assert.equal(writes.length, 0);
    for (const [index, value] of secrets.entries()) {
      await submit(value);
      await dialog.getByText(index ? /비밀번호를 변경했습니다/ : /공유를 시작했습니다/).waitFor();
      await dialog.getByText('공유 중', { exact: true }).waitFor();
      assert.ok(await inputs.evaluateAll(list => list.every(input => !input.value)), '저장 후 입력 비우기');
      assert.equal(writes.length, index + 1);
      await checkBounds(dialog);
    }
    page.once('dialog', dialog => dialog.accept());
    await click(button(dialog, '공유 중지'));
    await dialog.getByText('공유를 중지했습니다.').waitFor();
    assert.deepEqual(writes, [true, true, false]);
    assert.equal(await button(dialog, '공유 중지').count(), 0);
    await click(button(dialog, '닫기'));
    await dialog.waitFor({ state: 'hidden' });
  }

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
  assert.ok(![...secrets, phone].some(value => saved.includes(value)), '비밀번호 또는 연락처 저장');
  assert.equal(reads, admin ? 1 : 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('여백 신청서', width, admin ? '공유 설정·변경·중지' : '일반 계정 설정 숨김', '상세 복사·수동 선택 확인');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const width of [1366, 390, 320]) await Promise.all([true, false].map(admin => run(browser, width, admin)));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
