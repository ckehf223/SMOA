// Run with node test/mobile-layout.browser.cjs. PLAYWRIGHT_MODULE and CHROMIUM_PATH are optional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '..');
const origin = 'http://layout.test';
const index = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8')
  .replace('<script type="module" src="/assets/js/shell.js"></script>', '');

async function mount(page) {
  // Only serve local assets, with no account, API connection or saved preferences.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: index });
    if (!url.pathname.startsWith('/assets/')) return route.abort();
    const file = url.pathname.startsWith('/assets/design/')
      ? path.join(root, 'public/assets', path.basename(url.pathname))
      : path.join(root, 'frontend', url.pathname);
    return route.fulfill({ path: file });
  });
  await page.goto(origin);
  await page.evaluate(async () => {
    const { installTableViewports } = await import('/assets/js/table-viewport.js');
    const { installDatePickers } = await import('/assets/js/date-picker.js');
    const { styleStatusTabs } = await import('/assets/modules/status-tabs.js');
    const { mount } = await import('/assets/modules/yeobeak-applications.js');
    const { mobileRecordList } = await import('/assets/modules/mobile-record-list.js');
    const { h, table } = await import('/assets/js/ui.js');
    installTableViewports();
    installDatePickers();
    const container = h('div', { class: 'program-body' });
    const tabs = styleStatusTabs(h('div', {}, ['분석 요약', '전체 기록', '일별 활동 집계', '월별 찾기 실적',
      '체크리스트 분석', '장소별 비교', '타임별 비교'].map(text => h('button', { class: 'btn', text }))));
    const actions = h('div', { class: 'actions' }, ['연락처', '단계 이동', '비밀번호 초기화'].map(text =>
      h('button', { class: 'btn small', text })));
    const grid = mobileRecordList(table([{ label: '성명', key: 'name' }, { label: '관리', render: () => actions }],
      [{ name: '가상 사용자' }]), 0);
    document.querySelector('#main').replaceChildren(h('section', { class: 'program-page' }, container, tabs, grid));
    const row = { name: '가상 신청인', applicationId: '00000000-0000-4000-8000-000000000001',
      submittedAt: '2026-12-18T04:00:00Z', assigned: true, businessApplied: true, location: '군자' };
    await mount({
      programId: 'yeobeakApplications', container, initialQuery: new URLSearchParams(),
      me: { admin: true, permissions: { applicationReview: { write: true } } }, permissions: { read: true, write: true },
      api: { get: async url => url.endsWith('/calendar') ? { today: '2026-12-18', weekStart: 0 }
        : { items: [row], total: 1, page: 1, size: 25 } }
    });
  });
  await page.waitForSelector('.ya-table .smoa-grid');
  await page.waitForFunction(() => [...document.querySelectorAll('link[rel="stylesheet"]')].every(link => link.sheet));
}

async function check(page, width) {
  await page.setViewportSize({ width, height: 800 });
  const problems = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const issues = [];
    const title = document.querySelector('.ya-list-heading').getBoundingClientRect();
    const controls = document.querySelector('.ya-list-actions').getBoundingClientRect();
    if (title.right > controls.left + 1 && title.bottom > controls.top + 1) issues.push('overlapping title');
    if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('page overflow');
    for (const selector of ['.ya-list-heading h3', '.ya-result-count', '.ya-list-actions button', '.ya-name',
      '.ya-table .btn', '.status-tabs button > span', '.mobile-record-list .actions button']) {
      const nodes = document.querySelectorAll(selector);
      if (!nodes.length) issues.push('missing ' + selector);
      for (const node of nodes) {
        const range = new Range();
        range.selectNodeContents(node);
        const lines = [...range.getClientRects()].filter(r => r.width > 0);
        const box = node.getBoundingClientRect();
        if (!lines.length || lines.some(r => r.top > lines[0].bottom || r.left < box.left - 1 || r.right > box.right + 1))
          issues.push('wrapped or clipped ' + node.textContent);
      }
    }
    const dates = document.querySelectorAll('.ya-date-pair .smoa-date-text');
    if (dates.length !== 2) issues.push('missing date fields');
    for (const input of dates) {
      if (input.clientWidth < 90 || input.scrollWidth > input.clientWidth + 2) issues.push('short date field');
    }
    return issues;
  });
  assert.deepEqual(problems, [], 'Layout at ' + width + 'px: ' + problems.join(', '));
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const page = await browser.newPage({ isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await mount(page);
    for (const width of [320, 360, 390, 430, 768, 844, 1024, 1366]) await check(page, width);
    assert.deepEqual(errors, []);
    console.log('Verified application heading, dates, action columns and tabs at 8 widths.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
