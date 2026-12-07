import { mountQualificationReview } from './qualification-review.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { badge, clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { mobileRecordList } from './mobile-record-list.js';


const PLACES = ['잠실', '건대', '군자', '천호'];
const ASSIGNMENTS = [['all', '전체'], ['assigned', '배정됨'], ['unassigned', '미배정'], ['cancelled', '신규 취소·원본 보관']];
const dateTimeFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const count = (value) => value.toLocaleString('ko-KR');
const display = (value) => typeof value === 'string' && value.trim() ? value : '—';
const gender = (value) => ({ M: '남', F: '여', MALE: '남', FEMALE: '여' })[value] || display(value);
const contact = (value) => typeof value === 'string' && /^\d{4}$/.test(value) ? '끝 4자리 ' + value : '—';
const button = (label, action) => h('button', { class: 'btn', type: 'button', text: label, onclick: action });

function submitted(value) {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormat.format(date);
}

function dateText(value) {
  return typeof value === 'string' && /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : display(value);
}

function assignment(row) {
  if (row.qualificationStatus === 'CANCELLED') return badge('신청 취소 · 원본 보관', 'warn');
  if (row.findingCancelled) return badge(`원본 보관 · ${display(row.districtName || row.districtCode)}`, 'warn');
  const label = row.assigned ? display(row.districtName || row.districtCode) : '미배정';
  return row.assigned ? label : badge(label, 'warn');
}

function detailGroup(title, values) {
  return h('section', { class: 'ya-detail-group' }, h('h4', { text: title }),
    h('dl', { class: 'ya-detail-fields' }, values.map(([label, value, wide]) =>
      h('div', { class: wide ? 'ya-wide' : null },
        h('dt', { text: label }), h('dd', {}, value instanceof Node ? value : display(value))))));
}

function applicationDetails(row) {
  const choices = Array.isArray(row.plans?.selected) ? row.plans.selected.filter((value) => typeof value === 'string' && value) : [];
  return [
    detailGroup('신청자 정보', [
      ['이름', row.name], ['전화번호', row.phone || contact(row.phoneLast4)], ['성별', gender(row.gender)],
      ['생년월일·나이 응답', row.originalBirthDate ?? dateText(row.birthDate)],
      ['접수 당시 나이', row.age], ['거주지', row.residence, true],
    ]),
    detailGroup('신청 응답', [
      ['필요한 디렉팅', row.directing], ['선호 장소', row.location], ['직종', row.occupation], ['공부·종사 분야', row.field],
      ['1–2년 이내 계획', choices.length ? h('ul', { class: 'ya-plan-list' },
        choices.map((value) => h('li', { text: value }))) : null, true],
      ...(row.plans?.other ? [['기타 계획', row.plans.other, true]] : []),
      ['체험 가능 일정·퇴근시간', row.availability, true], ['추천인 코드', row.referral, true], ['비고', row.notes, true],
    ]),
    detailGroup('접수·개인정보 동의', [
      ['접수번호', row.applicationId, true], ['신청 브랜드', row.source?.brandName || '여백'], ['접수 일시', submitted(row.submittedAt)],
      ['배정 구역', assignment(row)], ['개인정보 수집·이용', row.consented == null ? '—' : row.consented ? '동의' : '미동의'],
      ['동의 문구 버전', row.consentVersion], ['동의 일시', submitted(row.consentedAt)],
      ['대상자 정보', row.personId ? '연결됨' : '미연결'],
    ]),
  ];
}

export async function mount(ctx) {
  const BASE = '/api/programs/'+ctx.programId;
  const root = ctx.container;
  if (!document.querySelector('link[href="/assets/css/yeobeak-applications.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/yeobeak-applications.css' }));
  }
  root.classList.add('yeobeak-applications');

  const from = h('input', { type: 'date', 'aria-label': '접수 시작일' });
  const to = h('input', { type: 'date', 'aria-label': '접수 종료일' });
  const search = h('input', { type: 'search', maxlength: 100, autocomplete: 'off',
    placeholder: '이름, 접수번호, 전화 끝 4자리', 'aria-label': '신청서 검색' });
  const assigned = select(ASSIGNMENTS, ctx.programId === 'applicationReview' ? 'unassigned' : 'all', { 'aria-label': '배정 상태' });
  const place = select([['', '전체'], ...PLACES], '', { 'aria-label': '선호 장소' });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, icon('search'), '조회');
  const status = h('div', { class: 'ya-status' });
  const heading = h('h3', { id: 'yeobeak-list-title', tabindex: -1, text: '접수 목록' });
  const resultCount = h('p', { role: 'status' });
  const criteriaLabel = h('p', { class: 'ya-applied-filter', hidden: true });
  const results = h('div', { class: 'ya-results' });
  let currentRequest = 0;
  let hasResults = false;
  let activeCriteria;
  const sizeKey = `${ctx.programId}:접수 목록`;
  let pageSize = readTablePageSize(sizeKey);
  const sizeControl = tablePageSizeSelect(sizeKey, pageSize, (value) => {
    pageSize = value;
    void load(1, activeCriteria || queryValues());
  });

  const updateBounds = () => {
    from.max = to.value;
    to.min = from.value;
  };
  [from, to].forEach((input) => input.addEventListener('input', updateBounds));

  function queryValues() {
    const input = search.value.normalize('NFKC').trim();
    const digits = input.replace(/\D/g, '');
    if (/^(?:\+82|01[016789])[\d ().-]+$/.test(input) && digits.length >= 10 && digits.length <= 13) {
      search.value = digits.slice(-4);
    }
    return { from: from.value, to: to.value, q: search.value.trim(), assignment: assigned.value, place: place.value };
  }
  const reset = button('초기화', () => {
    form.reset();
    updateBounds();
    void load(1, queryValues());
  });

  const form = h('form', { class: 'panel ya-filters', 'aria-label': '신청서 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(1, queryValues()); } },
  h('div', { class: 'ya-filter-pair' }, field('접수 시작일', from), field('접수 종료일', to)),
  field('신청서 검색', search),
  h('div', { class: 'ya-filter-pair' }, field('배정 상태', assigned), field('선호 장소', place)),
  h('div', { class: 'ya-filter-actions' }, submit, reset));

  root.append(form, status, h('section', { class: 'panel ya-list', 'aria-labelledby': heading.id },
    h('header', { class: 'ya-list-head' }, heading, h('div', { class: 'actions' }, resultCount, sizeControl)), criteriaLabel, results));
  await load(1, queryValues());

  async function load(page, criteria, focusResults = false) {
    const id = ++currentRequest;
    activeCriteria = criteria;
    const query = new URLSearchParams({ page, size: pageSize });
    for (const [key, value] of Object.entries(criteria)) if (value) query.set(key, value);
    submit.disabled = true;
    results.setAttribute('aria-busy', 'true');
    clear(status).append(notice('info', '신청서를 조회하는 중입니다.'));
    try {
      const response = await ctx.api.get(BASE + '/page?' + query);
      if (id !== currentRequest || !root.isConnected) return;
      const pages = Math.max(1, Math.ceil(response.total / response.size));
      if (response.page > pages) return load(pages, criteria, focusResults);
      const restorePageFocus = focusResults && (results.querySelector('nav')?.contains(document.activeElement)
        || status.contains(document.activeElement) || document.activeElement === document.body);
      render(response, pages, criteria);
      hasResults = true;
      clear(status);
      if (restorePageFocus) (results.querySelector('nav:not([hidden]) [aria-current="page"]') || heading).focus({ preventScroll: true });
    } catch (error) {
      if (id !== currentRequest || !root.isConnected) return;
      clear(status).append(notice('error', errorMessage(error)),
        h('div', { class: 'ya-error-action' }, hasResults ? h('p', { text: '이전 조회 결과를 표시하고 있습니다.' }) : null,
          button('다시 조회', () => void load(page, criteria, focusResults))));
    } finally {
      if (id === currentRequest) {
        submit.disabled = false;
        results.removeAttribute('aria-busy');
      }
    }
  }

  function render({ items, total, page, size }, pages, criteria) {
    const filtered = Boolean(criteria.from || criteria.to || criteria.q || criteria.place || criteria.assignment !== 'all');
    const rangeEnd = Math.min((page - 1) * size + items.length, total);
    resultCount.textContent = items.length && pages > 1
      ? `${count((page - 1) * size + 1)}–${count(rangeEnd)} / ${count(total)}건` : `${count(total)}건`;
    criteriaLabel.hidden = !filtered;
    criteriaLabel.textContent = [
      criteria.from || criteria.to ? `${criteria.from || '처음'} ~ ${criteria.to || '최근'}` : null,
      criteria.q ? '검색 결과' : null,
      criteria.assignment !== 'all' ? ASSIGNMENTS.find(([key]) => key === criteria.assignment)?.[1] : null,
      criteria.place,
    ].filter(Boolean).join(' · ');

    if (!items.length) {
      clear(results).append(h('div', { class: 'ya-empty' },
        icon('file'),
        h('strong', { text: filtered ? '조회 조건에 맞는 신청서가 없습니다.' : '접수된 신청서가 없습니다.' }),
        filtered ? h('p', { text: '접수 날짜, 검색어 또는 분류를 바꿔 다시 조회해 주세요.' }) : null));
      return;
    }

    const grid = mobileRecordList(table([
      { label: '신청자', render: (row) => h('button', { class: 'ya-name', type: 'button',
        'aria-label': `${display(row.name)} 신청서 보기 (${submitted(row.submittedAt)})`,
        onclick: (event) => openDetail(row, event.currentTarget) }, display(row.name), h('span', { 'aria-hidden': 'true', text: '›' })) },
      { label: '접수 일시', render: (row) => submitted(row.submittedAt) },
      { label: '선호 장소', render: (row) => display(row.location) },
      { label: '연락처', render: (row) => row.phone || contact(row.phoneLast4) },
      { label: '배정 구역', render: assignment },
      { label: '합자 판별', render: row => ({O:'합자 O',X:'비합 X',REVIEW:'검토 필요'}[row.qualificationDecision] || '기존·미판별') },
    ], items), 0);
    grid.classList.add('ya-table');
    grid.dataset.tablePaging = 'external';
    grid.id = 'yeobeak-application-rows';

    clear(results).append(grid, tablePagination({ page, pages, controls: grid.id,
      label: '신청서 목록 페이지', onPage: value => load(value, criteria, true) }));
  }

  function openDetail(row, trigger) {
    const title = h('h3', { id: 'yeobeak-application-title', text: '신청서 · ' + display(row.name) });
    const content = h('div', { class: 'ya-dialog-content' });
    const dialog = h('dialog', { class: 'panel ya-dialog', 'aria-labelledby': title.id, onclose: () => {
      clear(content);
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
      else heading.focus({ preventScroll: true });
    } },
    h('header', { class: 'ya-dialog-head' },
      h('div', {}, title, h('p', { text: submitted(row.submittedAt) })), button('닫기', () => dialog.close())), content);
    root.append(dialog);
    dialog.showModal();
    void fetchDetail();

    async function fetchDetail() {
      clear(content).append(notice('info', '신청서 상세를 불러오는 중입니다.'));
      content.setAttribute('aria-busy', 'true');
      try {
        const data = await ctx.api.get(BASE + '/items/' + encodeURIComponent(row.applicationId));
        if (dialog.open && dialog.isConnected) {
          clear(content).append(...applicationDetails(data));
          await mountQualificationReview(ctx, content, data, async () => { await load(1,activeCriteria || queryValues()); });
        }
      } catch (error) {
        if (dialog.open && dialog.isConnected) clear(content).append(notice('error', errorMessage(error)),
          h('div', {}, button('다시 불러오기', () => void fetchDetail())));
      } finally {
        content.removeAttribute('aria-busy');
      }
    }
  }
}
