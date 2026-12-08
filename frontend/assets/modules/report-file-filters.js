import { field, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { seedQueryPeriod, calendarPeriod, weekNavigation } from './report-view.js';

export function reportFilters(calendar = {}, ctx = {}) {
  const now = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const search = h('input', { type: 'search', 'aria-label': '통합 검색', placeholder: '대상자 이름, 인도자 검색' });
  const basis = select([['registered', '등록일 기준'], ['activity', '활동일 기준'], ['transition', '단계 변경일']], 'registered', { 'aria-label': '기간 기준' });
  const from = h('input', { type: 'date', 'aria-label': '시작일' });
  const to = h('input', { type: 'date', 'aria-label': '종료일' });
  const classification = select([['','전체 분류'], '노방','소셜링','온라인','세미나','기타',['__unclassified__','미입력']], '');
  const status = select([['', '전체'], ['active', '진행'], ['dropped', '탈락']], '');
  const className = h('input', { placeholder: '전체 반' });
  const employment = h('input', { placeholder: '전체 직업 구분' });
  let binding;
  const expanded = ctx.viewState?.get('file.more',false) === true;
  const more = h('div', { id: 'file-filter-more', class: 'file-filter-more', hidden: !expanded },
    field('진행 상태', status), field('반', className), field('직업 구분', employment));
  const toggle = h('button', { type: 'button', class: 'btn', 'aria-controls': more.id, 'aria-expanded': String(expanded),
    onclick: () => { more.hidden = !more.hidden; toggle.setAttribute('aria-expanded', String(!more.hidden)); ctx.viewState?.set('file.more',!more.hidden); } }, icon('filter'), '상세 조건');
  const hint = h('span', { class:'file-filter-hint', text:'선택한 조건에 맞는 출력 양식을 엑셀 보고서 만들기에서 선택하세요.' });
  function dates(start, end) { from.value = start; to.value = end; from.max = end; to.min = start; binding?.capture(); }
  from.addEventListener('input', () => { to.min = from.value; });
  to.addEventListener('input', () => { from.max = to.value; });
  function preset(label) {
    const yesterday = new Date(Date.parse(now + 'T00:00:00Z') - 86400000).toISOString().slice(0,10);
    if (label === '조건 초기화') {
      search.value = classification.value = status.value = className.value = employment.value = '';
      basis.value = 'registered';
      dates(...calendarPeriod('week',calendar.weekStart,now));
    } else if (label === '오늘') dates(now,now);
    else if (label === '전일') dates(yesterday,yesterday);
    else dates(...calendarPeriod(({ 금주:'week',금월:'month',전체:'all' })[label],calendar.weekStart,now));
  }
  preset('조건 초기화');
  const element = h('section', { class:'file-filter-panel', 'aria-label':'검색 조건' },
    h('div', { class:'file-filter-main' }, search, basis,
      h('div', { class:'file-filter-dates' }, from, h('span', { 'aria-hidden':'true',text:'—' }), to), field('분류2', classification), toggle),
    more, h('div', {class:'file-filter-foot'}, ...weekNavigation(from, to, calendar, () => dates(from.value, to.value)),
      ...['오늘','전일','금주','금월','전체','조건 초기화'].map(label =>
      h('button',{type:'button',class:'btn',text:label,onclick:()=>preset(label)})),hint));
  const controls={from,to,basis,q:search,classification2:classification,status,className,employment};
  for(const [key,control]of Object.entries(controls))if(ctx.initialQuery?.has(key)){
    const value=ctx.initialQuery.get(key);
    if(control.tagName==='SELECT'&&![...control.options].some(option=>option.value===value))continue;
    control.value=value;
  }
  seedQueryPeriod(ctx,'file.filters',{from,to},calendar);
  binding=ctx.viewState?.bind('file.filters',controls,{afterRestore(){from.max=to.value;to.min=from.value;}});
  return { element, value: () => ({from:from.value,to:to.value,basis:basis.value,classification2:classification.value,
    q:search.value.trim(),status:status.value,className:className.value.trim(),employment:employment.value.trim()}) };
}

export function matchesReport(report, filters) {
  if (filters.basis === 'activity' && !['daily','regionData'].includes(report.program)) return false;
  if (filters.basis === 'transition' && report.program !== 'stages') return false;
  if ((filters.q || filters.status) && report.program !== 'people') return false;
  if ((filters.classification2 || filters.className || filters.employment) && report.program !== 'regionData') return false;
  return true;
}
