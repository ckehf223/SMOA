// Spring 빌드와 가상 응답으로 저장 → 재조회 → 같은 항목 다시 열기를 확인한다.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'),
  { respond, me } = require('./fixtures.cjs');
const dist = path.resolve(__dirname, '../../dist-spring'),
  origin = 'https://react.test';

function serve(route, p) {
  const file = path.join(dist, p.startsWith('/assets/') ? p : 'index.html');
  return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
}
async function runEditor(browser, id, width = 1366) {
  const page = await browser.newPage({
    viewport: { width, height: 820 },
    locale: 'ko-KR',
    isMobile: width < 700,
    hasTouch: width < 700,
  });
  page.setDefaultTimeout(12000);
  const after = id.startsWith('after'),
    activity = id === 'activities',
    base = '/api/programs/' + id,
    prev = '가상이전',
    next = '가상변경',
    url = after || activity ? '/page' : '/data/list';
  let saved = prev,
    reads = 0,
    pages = 0,
    writes = 0,
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      reply = (json) => route.fulfill({ json });
    if (u.origin !== origin) {
      errors.push(u.origin);
      return route.abort();
    }
    if (p === '/api/auth/me') return reply(me);
    if (p === '/api/auth/csrf') return reply({ headerName: 'X-CSRF-TOKEN', token: 'fixture' });
    if (req.method() !== 'GET') {
      if (!(
        /\/after(Organizer|Participant)\/items\/[^/]+\/name$/.test(p) ||
        p === base + '/time-segments/1' ||
        p === base + '/data/roster-rules'
      )) {
        errors.push(p);
        return route.abort();
      }
      const body = req.postDataJSON();

      writes++;
      saved = after ? (body.memberId === '2' ? next : prev) : activity ? body.place : body.excludedText;
      return reply({ activityRows: 1 });
    }
    if (p === base + url) {
      pages++;
      const data = respond(p, u.searchParams, {});
      if (activity) data.items[0].place = saved;
      if (after) data.items[0].name = saved;
      return reply(data);
    }
    const revision = String(writes + 1);
    if (p === base + '/time-segments/1') {
      reads++;
      return reply({ ...respond(p, u.searchParams, {}), place: saved, linkedReport: 1, revision });
    }
    if (p === base + '/data/roster-rules') {
      reads++;
      return reply({ writable: true, revision, excludedText: saved, aliasesText: '' });
    }
    if (p.endsWith('/name-options')) {
      reads++;
      return reply({
        source: { date: '2026-12-22', activityRows: 1, name: saved, revision },
        members: [{ id: '2', name: next, regionCode: 'R1', districtCode: 'D1' }],
      });
    }
    if (p.startsWith('/api/')) return reply(respond(p, u.searchParams, {}) ?? {});
    return serve(route, p);
  });
  const btn = (root, name) => root.getByRole('button', { name, exact: true }).first(),
    dialog = page.getByRole('dialog');
  const open = btn(page, after ? '이름 수정' : activity ? '수정' : '활동자 제외·이름 통합');
  const field = after
    ? dialog.locator('.after-report-name-before')
    : activity
      ? dialog.locator('input[name=place]')
      : dialog.locator('textarea').first();
  try {
    await page.goto(origin + '/#/' + id + (id === 'afterAll' ? '?tab=records' : ''));
    await open.click();
    await field.waitFor();
    if (after) await dialog.locator('select').selectOption('2');
    else await field.fill(next);
    await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === base + url),
      btn(dialog, after ? '반영하기' : activity ? '저장' : '활동자 설정 저장').click(),
    ]);
    await dialog.waitFor({ state: 'hidden' });
    if (await btn(page, '조회').count())
      await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === base + url), btn(page, '조회').click()]);
    await open.click();
    await field.waitFor();
    const actual = after ? await field.innerText() : await field.inputValue();
    assert.deepEqual(errors, [], id);
    assert.equal(writes, 1, id);
    assert.ok(pages >= 2, id);
    assert.equal(reads, 2, id);
    assert.equal(saved, next, id);
    assert.ok(actual.includes(next), id);
  } finally {
    await page.close();
  }
}
async function runDaily(b, id) {
  const base = '/api/programs/dailyEvangelism/data',
    scope = { date: '2026-12-23', regionCode: 'R1', districtCode: 'D1' };
  const page = await b.newPage({ viewport: { width: 1366, height: 900 }, locale: 'ko-KR' });
  page.setDefaultTimeout(12000);
  const btn = (root, name) => root.getByRole('button', { name, exact: true }).first(),
    dialog = page.getByRole('dialog');
  let reads = {},
    writes = [],
    errors = [],
    changed = false;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      s = p.slice(base.length),
      reply = (json) => route.fulfill({ json });
    if (u.origin !== origin) {
      errors.push(u.origin);
      return route.abort();
    }
    if (p === '/api/auth/me') return reply(me);
    if (p === '/api/auth/csrf') return reply({ headerName: 'X-CSRF-TOKEN', token: 'fixture' });
    if (req.method() !== 'GET') {
      if (!p.startsWith(base) || !['/deletion-requests/1/review', '/targets/1/hold', '/holds/H1/restore'].includes(s)) {
        errors.push(p);
        return route.abort();
      }
      writes.push(s);
      changed = true;
      return reply({ ...scope, personId: '1' });
    }
    if (p.startsWith(base)) reads[s] = (reads[s] || 0) + 1;
    const held = (id === 'restore') !== changed;
    const person = {
      ...scope,
      name: '가상대상',
      personId: '1',
      stageCode: 'CB',
      stageName: '찾B',
      status: 'ACTIVE',
      reportGroup: 'NEW',
      findDate: scope.date,
      revision: 'v1',
      introducer: '가상인도자',
    };
    const removal = {
      ...scope,
      id: '1',
      name: '가상삭제',
      status: changed ? 'REJECTED' : 'PENDING',
      reviewNote: changed ? '가상반려' : '',
      districtName: '가상구역',
    };
    if (s === '/deletion-requests') return reply([removal]);
    if (s === '/deletion-requests/1') return reply({ request: removal, canReview: !changed, canApprove: !changed });
    if (s === '/context')
      return reply({
        ...respond(p, u.searchParams, {}),
        ...scope,
        writable: true,
        confirmed: false,
        members: [],
        targets: held ? [] : [person],
      });
    if (s === '/holds') return reply({ items: held ? [{ ...person, holdId: 'H1', canResubmit: true }] : [] });
    if (p.startsWith('/api/')) return reply(respond(p, u.searchParams, {}) ?? {});
    return serve(route, p);
  });
  try {
    const tab = id === 'delete' ? 'deletions' : id === 'report' ? 'report' : 'targets';
    await page.goto(origin + '/#/dailyEvangelism?' + new URLSearchParams({ ...scope, tab }));
    if (id === 'delete') {
      const review = btn(page, '상세·검토');
      await review.click();
      await dialog.locator('textarea').fill('가상반려');
      await btn(dialog, '반려').click();
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.daily-deletion-panel').getByText('반려', { exact: true }).filter({ visible: true }).first().waitFor();
    } else if (id === 'hold') {
      await btn(page, '보류').click();
      await btn(dialog, '보류').click();
      await dialog.waitFor({ state: 'hidden' });
    } else if (id === 'restore') {
      await page.locator('.daily-held-panel summary').click();
      await btn(page, '찾B로 복귀').click();
    } else {
      await page.locator('#daily-period-day').waitFor();
    }
    await page.locator('#daily-report-content[aria-busy=false]').waitFor();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/data/context?')),
      btn(page.locator('.daily-report-scope'), '조회').click(),
    ]);
    await page.locator('#daily-report-content[aria-busy=false]').waitFor();
    if (id === 'delete') await reviewDetail();
    async function reviewDetail() {
      await btn(page, '상세·검토').click();
      await dialog.locator('dl').waitFor();
    }
    const state =
      id === 'delete'
        ? await dialog.locator('dl').innerText()
        : id === 'report'
          ? String(reads['/summary'])
          : await page.locator('.daily-held-count').innerText();
    assert.deepEqual(errors, [], id);
    assert.equal(writes.length, id === 'report' ? 0 : 1, id);
    assert.ok(reads['/context'] >= 2, id);
    if (id === 'report') {
      assert.equal(reads['/summary'], 2);
      assert.equal(reads['/text-report'], 2);
    } else if (id === 'delete') {
      assert.ok(state.includes('가상반려'));
      assert.ok(state.includes('반려'));
      assert.equal(reads['/deletion-requests/1'], 2);
    } else {
      assert.equal(state, id === 'hold' ? '1건' : '0건', id);
      assert.ok(reads['/holds'] >= 2, id);
    }
  } finally {
    await page.close();
  }
}
async function runLinked(b, id) {
  const page = await b.newPage({ viewport: { width: 1366, height: 900 }, locale: 'ko-KR' });
  page.setDefaultTimeout(12000);
  const dialog = page.getByRole('dialog'),
    btn = (root, name) => root.getByRole('button', { name, exact: true }).first(),
    base = '/api/programs/' + id,
    calling = id === 'callingManage',
    org = id === 'organization',
    appId = '11111111-1111-4111-8111-111111111111';
  let reads = 0,
    pages = 0,
    errors = [],
    current = '가상이전',
    changed = '가상변경',
    name = '가상신청';
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      reply = (json) => route.fulfill({ json });
    if (u.origin !== origin || req.method() !== 'GET') {
      errors.push('external or write');
      return route.abort();
    }
    if (p === '/api/auth/me') return reply(me);
    if (p === base + '/page') {
      pages++;
      const data = respond(p, u.searchParams, {});
      if (calling) {
        data.items = [{ id: '1', personId: '1', personName: name, rowVersion: '1' }];
        data.summary = respond('/api/programs/callingManage/summary', u.searchParams, {});
      } else
        data.items = [
          { applicationId: appId, name, submittedAt: '2026-12-01T10:00:00Z', referral: current, qualificationDecision: 'O' },
        ];
      return reply(data);
    }
    if (p === base + '/data/list' && org) {
      pages++;
      const data = respond(p, u.searchParams, {});
      data.members[0].name = current;
      return reply(data);
    }
    if (p === '/api/programs/people/items/1' || p === base + '/items/' + appId) {
      reads++;
      return reply({ name, place: current, referral: current, applicationId: appId });
    }
    if (p.startsWith('/api/')) return reply(respond(p, u.searchParams, {}) ?? {});
    return serve(route, p);
  });
  try {
    await page.goto(origin + '/#/' + id);
    if (org) {
      const input = page.getByPlaceholder('이름, 구역, 반');
      await page.getByText(current, { exact: true }).first().waitFor();
      await input.fill('가상');
      await Promise.all([page.waitForResponse((r) => r.url().includes('organization/data/list')), btn(page, '조회').click()]);
      current = changed;
      await input.fill('');
      await Promise.all([page.waitForResponse((r) => r.url().includes('organization/data/list')), btn(page, '조회').click()]);
      await page.getByText(changed, { exact: true }).first().waitFor();
    } else {
      const open = calling ? page.locator('.calling-target-link').first() : page.locator('.ya-name').first();
      await open.click();
      await dialog.getByText(current, { exact: true }).first().waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      current = changed;
      await Promise.all([page.waitForResponse((r) => r.url().includes(base + '/page')), btn(page, '조회').click()]);
      await open.click();
      await dialog.locator('dd').first().waitFor();
    }
    const area = org ? page.locator('.program-page') : dialog;
    const actual = (await area.innerText()).includes(changed) ? 'fresh' : 'stale';
    assert.equal(actual, 'fresh', id);
    assert.deepEqual(errors, [], id);
    assert.equal(org ? pages : reads, org ? 3 : 2, id);
  } finally {
    await page.close();
  }
}
// 저장 직후 목록 응답을 보류한 상태에서 이전 행을 다시 편집할 수 없어야 한다.
async function runRow(browser, id) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'ko-KR' });
  page.setDefaultTimeout(12000);
  const user = id === 'users',
    program = id === 'programs',
    org = id === 'organization',
    pkg = id === 'permissions';
  const base = user
    ? '/api/admin/accounts'
    : program
      ? '/api/admin/programs'
      : pkg
        ? '/api/admin/packages'
        : '/api/programs/' + id + '/data/list';
  const field = user ? 'displayName' : 'name',
    rowName = program ? 'dashboard' : '가상이전',
    next = '가상변경';
  let saved = rowName,
    reads = 0,
    writes = 0,
    errors = [];
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      reply = (json) => route.fulfill({ json });
    if (u.origin !== origin) {
      errors.push(u.origin);
      return route.abort();
    }
    if (p === '/api/auth/me') return reply(me);
    if (p === '/api/auth/csrf') return reply({ headerName: 'X-CSRF-TOKEN', token: 'fixture' });
    if (req.method() !== 'GET') {
      if (!['PUT', 'PATCH'].includes(req.method())) {
        errors.push(p);
        return route.abort();
      }
      writes++;
      saved = req.postDataJSON()[field];
      return reply(pkg ? { ...respond(base, u.searchParams, {})[0], superAdmin: false, name: saved } : {});
    }
    if (p === base) {
      reads++;
      const data = structuredClone(respond(p, u.searchParams, {}));
      const item = (data.members || data.items || data)[0];
      if (pkg) item.superAdmin = false;
      item[field] = saved;
      if (writes) await gate;
      return reply(data);
    }
    if (p.startsWith('/api/')) return reply(respond(p, u.searchParams, {}) ?? {});
    return serve(route, p);
  });
  const btn = (root, name) => root.getByRole('button', { name, exact: true }).first(),
    dialog = page.getByRole('dialog');
  const open = btn(page, user ? 'test 수정' : program ? 'dashboard 수정' : org ? '편집' : '수정');
  const input = pkg
    ? page.locator('.package-editor input:not([type=checkbox])').first()
    : dialog.locator('input[name=' + field + ']');
  try {
    await page.goto(origin + '/#/' + id);
    if (program) await btn(page, '프로그램 정보').click();
    if (!pkg) await open.click();
    await input.waitFor();
    assert.equal(await input.inputValue(), rowName, id);
    await input.fill(next);
    await Promise.all([
      page.waitForRequest((r) => r.method() === 'GET' && new URL(r.url()).pathname === base),
      btn(pkg ? page : dialog, pkg ? '패키지 저장' : '저장').click(),
    ]);
    if (!pkg) await dialog.waitFor({ state: 'hidden' });
    await (pkg ? input : open).locator('xpath=ancestor::*[@inert]').first().waitFor({ state: 'attached' });

    release();
    await (pkg ? input : program ? btn(page, next + ' 수정') : open).waitFor();
    await page.waitForFunction(
      () =>
        !document.querySelector(
          '.program-page [inert] .identity-directory, .program-page [inert] .package-editor, .program-page .business-results[inert]',
        ),
    );
    if (!pkg) await (program ? btn(page, next + ' 수정') : open).click();
    await input.waitFor();
    assert.deepEqual(errors, [], id);
    assert.equal(writes, 1, id);
    assert.equal(reads, 2, id);

    assert.equal(saved, next, id);
    assert.equal(await input.inputValue(), next, id);
  } finally {
    release();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const [fn, ids] of [
      [runEditor, ['activities', 'regionalActivity', 'afterAll', 'afterOrganizer', 'afterParticipant']],
      [runDaily, ['delete', 'hold', 'restore', 'report']],
      [runRow, ['users', 'programs', 'organization', 'codes', 'permissions']],
      [runLinked, ['yeobeakApplications', 'applicationReview', 'callingManage', 'organization']],
    ]) {
      for (const id of ids) {
        await fn(browser, id);
        console.log('PASS', fn.name, id);
      }
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
