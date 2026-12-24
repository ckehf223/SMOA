import { mountQualificationReview, mountApplicationResubmission } from './qualification-review.js';
import { qualificationButton } from './qualification-badge.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { preserveScrollPosition } from '../js/scroll-position.js';
import { badge, clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { mobileRecordList } from './mobile-record-list.js';
import { seedQueryPeriod, calendarPeriod, weekNavigation } from './report-view.js';
import { canManageApplications, openApplicationEntry, mountApplicationActions } from './application-management.js';


const PLACES = ['잠실', '건대', '군자', '천호'];
const ASSIGNMENTS = [['all', '전체'], ['assigned', '배정됨'], ['unassigned', '검토·배정 대기'], ['cancelled', '신규 취소·원본 보관']];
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
  if(row.qualificationStatus==='CALLING_ONLY')return badge('콜링시트만 반영','ok');
  if(row.qualificationStatus==='HOLD_DELETED')return badge('구역 보류 삭제','warn');
  if(row.manual&&!row.businessApplied)return badge('신청서 등록 · 업무 미반영','warn');
  if (row.qualificationStatus === 'PENDING' && row.regionCode && row.districtCode) return badge(display(row.districtName || row.districtCode)+' · 관리자승인 대기중', 'warn');
  if (row.qualificationStatus === 'HELD') return badge('구역 보류함', 'warn');
  if (row.qualificationStatus === 'CANCELLED') return badge('신청 취소 · 원본 보관', 'warn');
  if (row.findingCancelled) return badge(`원본 보관 · ${display(row.districtName || row.districtCode)}`, 'warn');
  const label = row.assigned ? display(row.districtName || row.districtCode) : '검토·배정 대기';
  return row.assigned ? label : badge(label, 'warn');
}

function detailGroup(title, values, className='') {
  return h('section', { class: 'ya-detail-group'+(className?' '+className:'') }, h('h4', { text: title }),
    detailFields(values));
}

function detailFields(values) {
  return h('dl', { class: 'ya-detail-fields' }, values.map(([label, value, wide]) =>
      h('div', { class: wide ? 'ya-wide' : null },
        h('dt', { text: label }), h('dd', {}, value instanceof Node ? value : display(value)))));
}

function applicationDetails(row) {
  const choices = Array.isArray(row.plans?.selected) ? row.plans.selected.filter((value) => typeof value === 'string' && value) : [];
  const extras=[
    ['1–2년 이내 계획',choices.length?h('ul',{class:'ya-plan-list'},choices.map(value=>h('li',{text:value}))):null,true],
    ...(row.plans?.other?[['기타 계획',row.plans.other,true]]:[]),
    ['가능 일정 원문',row.availability,true],
    ['비고',row.notes,true],
  ];
  return [h('div',{class:'ya-detail-overview'},
    h('div',{class:'ya-applicant-column'},detailGroup('신청자 정보', [
      ['이름', row.name], ['성별', gender(row.gender)],
      ['생년월일·나이 원문', row.originalBirthDate ?? dateText(row.birthDate)],
      ['한국나이', row.age || '해석되지 않음 — 원문 확인'], ['연락처', row.phone || contact(row.phoneLast4)],
      ['거주지', row.residence],
    ],'ya-applicant-information'),detailGroup('신청 정보',extras,'ya-application-information')),
    detailGroup('신청 응답', [
      ['공부·종사 분야', row.field, true], ['직종', row.occupation], ['선호 장소', row.location],
      ['추천인', row.referral], ['배정 구역', assignment(row)], ['필요한 디렉팅', row.directing, true],
    ],'ya-application-response')),
    h('section',{class:'ya-consent','aria-label':'개인정보 동의'},
      h('strong',{text:'개인정보 수집·이용'}),
      badge(row.consented==null?'확인 필요':row.consented?'동의':'미동의',row.consented?'ok':'warn'),
      h('span',{class:'muted',text:'동의 일시 '+submitted(row.consentedAt)})),
  ];
}

export async function mount(ctx) {
  const BASE = '/api/programs/'+ctx.programId;
  const root = ctx.container;
  const calendar = await ctx.api.get('/api/auth/calendar').catch(() => null) || {};
  if (!root.isConnected) return;
  if (!document.querySelector('link[href="/assets/css/yeobeak-applications.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/yeobeak-applications.css' }));
  }
  root.classList.add('yeobeak-applications');

  const from = h('input', { type: 'date', 'aria-label': '접수 시작일' });
  const to = h('input', { type: 'date', 'aria-label': '접수 종료일' });
  const search = h('input', { type: 'search', maxlength: 100, autocomplete: 'off',
    placeholder: '이름, 전화번호 끝 4자리', 'aria-label': '신청서 검색' });
  const assigned = select(ASSIGNMENTS, ctx.programId === 'applicationReview' ? 'unassigned' : 'all', { 'aria-label': '배정 상태' });
  const place = select([['', '전체'], ...PLACES], '', { 'aria-label': '선호 장소' });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, icon('search'), '조회');
  const status = h('div', { class: 'ya-status' });
  const heading = h('h3', { id: 'yeobeak-list-title', tabindex: -1, text: '접수 목록' });
  const resultCount = h('span', { class:'ya-result-count',role: 'status' });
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
  seedQueryPeriod(ctx,'application-query',{from,to},calendar);
  const remembered=ctx.viewState?.bind('application-query',{from,to,search,assigned,place},{afterRestore:updateBounds});
  updateBounds();

  function queryValues() {
    const input = search.value.normalize('NFKC').trim();
    const digits = input.replace(/\D/g, '');
    if (/^(?:\+82|01[016789])[\d ().-]+$/.test(input) && digits.length >= 10 && digits.length <= 13) {
      search.value = digits.slice(-4);
    }
    remembered?.capture();
    return { from: from.value, to: to.value, q: search.value.trim(), assignment: assigned.value, place: place.value };
  }
  const reset = button('초기화', () => {
    form.reset();
    seedQueryPeriod(ctx,'application-query',{from,to},calendar);
    assigned.value=ctx.programId==='applicationReview'?'unassigned':'all';
    updateBounds();
    void load(1, queryValues());
  });

  const form = h('form', { class: 'panel ya-filters', 'aria-label': '신청서 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(1, queryValues()); } },
  h('div', { class: 'ya-filter-pair ya-date-pair' }, field('접수 시작일', from), field('접수 종료일', to)),
  field('신청서 검색', search),
  h('div', { class: 'ya-filter-pair' }, field('배정 상태', assigned), field('선호 장소', place)),
  h('div', { class: 'ya-filter-actions' }, submit, reset),
  h('div', { class: 'ya-period-buttons', role: 'group', 'aria-label': '조회 기간 빠른 선택' },
      ...weekNavigation(from, to, calendar, () => { updateBounds(); form.requestSubmit(); }),
      [['yesterday','어제'],['today','오늘'],['week','금주'],['month','금월'],['all','전체']].map(([period,label]) => button(label, () => {
        [from.value,to.value]=calendarPeriod(period,calendar?.weekStart,calendar?.today);
        for(const control of [from,to])control.dispatchEvent(new Event('input',{bubbles:true}));
        updateBounds();form.requestSubmit();
      }))));

  root.append(form, status, h('section', { class: 'panel ya-list', 'aria-labelledby': heading.id },
    h('header', { class: 'ya-list-head' }, h('div',{class:'ya-list-heading'},heading,resultCount), h('div',{class:'ya-list-actions'},
      canManageApplications(ctx)?button('신청서 신규 등록',event=>void openApplicationEntry(ctx,BASE,event.currentTarget,async saved=>{
        await load(1,activeCriteria||queryValues());openDetail({applicationId:saved.applicationId},heading);
      })):null,sizeControl)), criteriaLabel, results));
  await load(ctx.viewState?.page?.() || 1, queryValues());
  const routedApplication=ctx.initialQuery?.get('applicationId');
  if(root.isConnected&&routedApplication&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(routedApplication)){
    openDetail({applicationId:routedApplication},heading);
  }

  function load(...args) {
    return preserveScrollPosition(root, () => loadData(...args));
  }

  async function loadData(page, criteria, focusResults = false) {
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
      ctx.viewState?.set('workspace.page', response.page);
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
    resultCount.textContent = `${count(total)}건`;
    resultCount.setAttribute('aria-label',`접수 목록 전체 ${count(total)}건`);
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
      { label: '배정 구역', render: assignment },
      { label: '추천인', render: (row) => display(row.referral) },
      { label: '합자 판별', render: row => row.qualificationStatus==='CALLING_ONLY'?'—':row.manual&&!row.businessApplied?'업무 반영 대기':qualificationButton(row.qualificationDecision,{'aria-label':display(row.name)+' 합자 판별 보기',onclick:event=>openDetail(row,event.currentTarget,'qualification')}) },
      ...((ctx.programId==='applicationReview'?ctx.permissions:ctx.me?.permissions?.applicationReview)?.write ? [{label:'재상신',render:row=>row.qualificationStatus==='CALLING_ONLY'||row.manual&&!row.businessApplied?'—':h('button',{class:'btn small',type:'button',text:'재상신',onclick:event=>openDetail(row,event.currentTarget,'resubmission')})}] : []),
    ], items), 0);
    grid.classList.add('ya-table');
    grid.dataset.tablePaging = 'external';
    grid.id = 'yeobeak-application-rows';

    clear(results).append(grid, tablePagination({ page, pages, controls: grid.id,
      label: '신청서 목록 페이지', onPage: value => load(value, criteria, true) }));
  }

  function openDetail(row, trigger, mode='detail') {
    if(!root.isConnected)return;
    const title = h('h3', { id: 'yeobeak-application-title', text: row.name?display(row.name)+(mode==='qualification'?' 합자 판별':mode==='resubmission'?' 재상신':' 신청서'):'신청서 상세' });
    const submittedLabel=h('p',{text:row.submittedAt?submitted(row.submittedAt):''});
    const content = h('div', { class: 'ya-dialog-content' });
    const dialog = h('dialog', { class: 'panel ya-dialog', 'aria-labelledby': title.id, onclose: () => {
      clear(content);
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
      else heading.focus({ preventScroll: true });
    } },
    h('header', { class: 'ya-dialog-head' },
      h('div', {}, title, submittedLabel), button('닫기', () => dialog.close())), content);
    root.append(dialog);
    dialog.showModal();
    void fetchDetail();

    function fetchDetail() {
      return preserveScrollPosition(dialog, fetchDetailData);
    }

    async function fetchDetailData() {
      clear(content).append(notice('info', '신청서 상세를 불러오는 중입니다.'));
      content.setAttribute('aria-busy', 'true');
      try {
        const data = await ctx.api.get(BASE + '/items/' + encodeURIComponent(row.applicationId));
        if (dialog.open && dialog.isConnected) {
          title.textContent=display(data.name)+(mode==='qualification'?' 합자 판별':mode==='resubmission'?' 재상신':' 신청서');
          submittedLabel.textContent=submitted(data.submittedAt);
          clear(content);
          const changed=async outcome=>{
            await load(1,activeCriteria || queryValues());
            if(outcome?.resubmitted)return;
            if(outcome?.refreshDetail!==false&&dialog.open&&dialog.isConnected)await fetchDetail();
          };
          if(mode==='qualification')await mountQualificationReview(ctx,content,data,changed);
          else if(mode==='resubmission')await mountApplicationResubmission(ctx,content,data,changed);
          else {
            content.append(...applicationDetails(data));
            await mountApplicationActions(ctx,content,data,changed);
          }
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
