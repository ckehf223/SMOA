import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { introducerSelect, scopeQuery } from './performance-filters.js';
import { calendarPeriod } from './report-view.js';
import { growthTrend } from './growth-trend.js';
import { growthReport } from './growth-view.js';

export async function mountGrowth(ctx) {
  const href = '/assets/css/growth-analysis.css';
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
  const { choices, districts } = ctx.performanceOptions;
  const selection = ctx.performanceSelection || {};
  const [today] = calendarPeriod('today');
  const program = ctx.programId;
  const ui = {index:1, dimension:program==='regionData'?'place':'slot'};
  let anchor = today;
  const controls = {};
  if (program === 'classData') {
    controls.className = select([['','전체 반'],...choices.classes.map(c=>[c.value,c.label]),['__unclassified__','반 미입력']],
      selection.className, {name:'className'});
  } else {
    controls.district = select([['','전체 구역'],...districts.map(d=>[JSON.stringify([d.regionCode,d.districtCode]),d.name])],
      selection.district ?? JSON.stringify([selection.regionCode,selection.districtCode]), {name:'district'});
  }
  const person = program === 'memberData' ? introducerSelect(choices,districts,controls,selection.member,'개인') : null;
  if (person) controls.member = person.member;
  const form = h('form', {class:'panel growth-filters','aria-label':'성장 분석 조회 조건',
    onsubmit:event=>{event.preventDefault();void load();}},
    h('div',{class:'growth-basic'},controls.district?field('구역',controls.district):field('반',controls.className),
      person?.element,h('button',{class:'btn',type:'button',text:'전체 보기',onclick:()=>{
        for(const control of Object.values(controls))control.value='';
        person?.refresh('');
        void load();
      }})));
  const openGroup = id => {
    if (person) person.refresh(id);
    else if (controls.className) controls.className.value=id||'__unclassified__';
    else {
      const d=districts.find(row=>row.selection===id);
      if(!d)return false;
      controls.district.value=JSON.stringify([d.regionCode,d.districtCode]);
    }
    if(!(controls.member||controls.className||controls.district).value)return false;
    form.scrollIntoView({block:'start'});
    void load();
    return true;
  };
  ctx.filterHost.append(form);
  let period = 'trend';
  let metric = ctx.viewState?.get('growth.metric', 'findings');
  const periods = [['trend','종합 분석'], ['week', '단계 · 전주'], ['month', '단계 · 전월']].map(([key, label]) => h('button', {
    type: 'button', text: label, value: key, 'aria-pressed': String(key === period),
    onclick: () => {
      if (period === key) return;
      period = key;
      periods.forEach(button => button.setAttribute('aria-pressed', String(button.value === period)));
      void load();
    },
  }));
  const status = h('div', { role: 'status', class: 'growth-status' });
  const output = h('div', { class: 'growth-results' });
  const dates = h('div', { class: 'growth-dates' });
  const move = days => {
    const date=new Date(anchor+'T00:00:00Z');
    date.setUTCDate(date.getUTCDate()+days);
    const next=date.toISOString().slice(0,10);
    anchor=!days||next>today?today:next;
    void load();
  };
  const dateLabel=h('strong');
  const forward=h('button',{type:'button','aria-label':'7일 뒤',text:'›',onclick:()=>move(7)});
  const resetDate=h('button',{type:'button',text:'오늘',onclick:()=>move(0)});
  const calendar=h('div',{class:'growth-calendar',role:'group','aria-label':'기준일 이동'},
    h('button',{type:'button','aria-label':'7일 전',text:'‹',onclick:()=>move(-7)}),dateLabel,forward,resetDate);
  ctx.container.append(h('div', { class: 'growth-analysis' },
    h('div', { class: 'growth-toolbar' }, h('div', { class: 'growth-period', role: 'group', 'aria-label': '비교 기간' }, periods), calendar),
    dates,status,output));

  let request;
  ctx.signal?.addEventListener('abort', () => request?.abort(), { once: true });
  form.addEventListener('change', event => {
    if(Object.values(controls).includes(event.target))void load();
  });
  await load();

  async function load() {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    dateLabel.textContent='기준일 '+anchor;
    forward.disabled=resetDate.disabled=anchor===today;
    clear(dates);
    clear(output);
    status.textContent = period==='trend'?'활동 기록·시간·사후보고, 찾기 장소·요일·시간대와 단계별 실적을 비교하고 있습니다.':'두 기간의 실적을 비교하고 있습니다.';
    try {
      const query = scopeQuery(controls);
      query.set('period', period);
      query.set('anchor',anchor);
      const scope=Object.values(controls).filter(control=>control.value&&(!person?.member.value||control!==controls.district))
        .map(control=>control.selectedOptions[0].textContent);
      const data = await ctx.api.get(`/api/programs/${ctx.programId}/data/growth?${query}`, { signal });
      if (signal.aborted || !form.isConnected) return;
      if(period==='trend'){
        status.textContent=data.current.to===today?'오늘은 현재까지 입력된 기록을 포함합니다.':'';
        output.append(growthTrend(data,program,ui,openGroup));
        return;
      }
      const { current, previous } = data;
      const days = 1 + (Date.parse(current.to) - Date.parse(current.from)) / 86400000;
      const prior = period === 'week' ? '전주' : '전월';
      const range = ({ from, to }) => from === to ? from : from + ' ~ ' + to.slice(from.slice(0, 4) === to.slice(0, 4) ? 5 : 0);
      dates.append(h('strong', { text: range(current) }), h('span', { text: prior + ' ' + range(previous) }),
        h('span', { text: `각 ${days}일` }));
      status.textContent = [scope.join(' · '), current.to < data.anchor && '전월이 더 짧아 두 달의 집계 일수를 전월에 맞췄습니다.',
        current.to === today && '오늘 실적은 현재까지 입력된 건수입니다.'].filter(Boolean).join(' · ');
      if (!current.rows.length && !previous.rows.length) {
        output.append(notice('info', '두 기간에 기록된 단계 실적이 없습니다. 비교 날짜나 대상을 바꿔 보세요.'));
        return;
      }
      output.append(growthReport(data, ctx.programId, metric, key => {
        metric = key;
        ctx.viewState?.set('growth.metric', key);
      }));
    } catch (error) {
      if (signal.aborted || !form.isConnected) return;
      status.textContent = '';
      output.append(notice('error', errorMessage(error)));
    }
  }
}
