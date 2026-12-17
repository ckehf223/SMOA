import { h, clear, notice, table, select } from '../js/ui.js';
import { overviewCharts, rhythm, pairedBars } from './growth-charts.js';
import { weeklyEvidence, coaching } from './growth-plan.js';
import { findingAnalysis } from './growth-locations.js';
import { profiles, offsets, format, value, metricsFor, difference, insights } from './growth-insights.js';

const dates = win => win.from+' ~ '+win.to.slice(win.from.slice(0,4)===win.to.slice(0,4)?5:0);
const label = (row,program) => program==='regionData'?row.district:program==='memberData'?row.group+' · '+row.district:row.group;
const tileLabel = ({key,label})=>({participation:'참여율 (%)',proactiveDays:'적극 활동',
  leaders:'사후 주관 인원',reporters:'사후보고 인원',repeat:'2일 이상 참여'}[key]||label);
const change = (a,b,unit) => {
  const {text,delta}=difference(a,b,unit);
  return h('span',{'data-growth':!delta?'steady':delta>0?'up':'down',text});
};
function guidance(plan,changes,index) {
  const observation=item=>h('article',{},h('b',{text:item.title}),h('strong',{text:item.proof}),h('p',{text:item.meaning}));
  const observations=(title,items,fallback,type)=>h('section',{class:'gt-observations '+type},
    h('h4',{text:title}),items.length?items.slice(0,2).map(observation):h('p',{class:'muted',text:fallback}),
    items.length>2?h('details',{},h('summary',{text:title+' '+(items.length-2)+'개 더 보기'}),items.slice(2).map(observation)):null);
  return h('section',{class:'growth-card trend-readout'},
    h('div',{class:'growth-heading'},h('h3',{text:'기준 7일의 변화'}),h('span',{class:'muted',text:offsets[index]+' 대비'})),
    h('div',{class:'trend-notes'},
      observations('잘하고 있는 점',plan.strengths,'확인할 기록이 더 필요합니다. 다음 활동과 사후보고를 남기면 같은 요일끼리 비교할 수 있습니다.','gt-positive'),
      observations('점검할 부분',plan.risks,'현재 기록에서 뚜렷한 감소는 보이지 않습니다. 다음 7일에도 같은 조건에서 유지되는지 확인해 보세요.','gt-warning')),
    h('section',{class:'gt-next',tabindex:'-1'},h('div',{class:'growth-heading'},h('h3',{text:'다음 7일에 시도할 활동'}),
      h('small',{text:'우선순위가 높은 순서입니다.'})),
      h('div',{class:'gt-steps'},plan.plans.map(({title,task,measure},i)=>h('article',{},
        h('h4',{},h('span',{text:i+1}),title),h('p',{text:task}),h('div',{},h('b',{text:'7일 뒤 확인'}),h('p',{text:measure})))))),
    changes.length?h('details',{class:'gt-facts'},h('summary',{text:'지표별 변화 더 보기 ('+changes.length+')'}),
      h('ul',{},changes.map(text=>h('li',{text})))):null);
}

export function growthTrend(data,program,ui,openGroup){
  const profile=profiles[program], windows=[data.current,data.previous,...data.history];
  const groups=new Map(), values=windows.map(win=>new Map(win.rows.map(row=>{
    if(!groups.has(row.selection)) groups.set(row.selection,label(row,program));
    return [row.selection,row.values];
  })));
  if(!groups.size)return notice('info','여섯 기간에 확인할 업무 기록이 없습니다. 기준일이나 대상을 바꿔 보세요.');
  let index=ui.index, dimension=ui.dimension;
  let selection=groups.size===1?[...groups.keys()][0]:null;
  const scopeName=h('strong'), back=h('button',{type:'button',class:'btn small',text:'비교 목록',onclick:()=>{selection=null;render();}});
  const body=h('div',{class:'growth-report'}), periodLabel=h('p',{class:'muted'});
  const buttons=offsets.slice(1).map((text,i)=>h('button',{type:'button',text,onclick:()=>choose(i+1)}));
  const header=h('div',{class:'growth-card trend-top',tabindex:'-1'},
    h('div',{class:'growth-heading'},h('h3',{text:profile.title}),scopeName,back),
    h('div',{class:'growth-period',role:'group','aria-label':'비교 시점'},buttons),periodLabel);
  function choose(i){
    ui.index=index=i;
    render();
    buttons[i-1].focus({preventScroll:true});
  }
  function render(){
    scopeName.textContent=selection===null?'전체 '+profile.unit:groups.get(selection);
    back.hidden=selection===null||groups.size<2;
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i+1)));
    periodLabel.replaceChildren(h('span',{text:'기준 '+dates(windows[0])}),h('span',{text:offsets[index]+' '+dates(windows[index])}));
    const individual=program==='memberData'&&selection!==null;
    const series=windows.map((win,i)=>selection!==null?values[i].get(selection):win.rows.length?win.total:null);
    const sets=metricsFor(program,data.metrics,individual);
    const lead=profile.lead.map(k=>sets.flatMap(s=>s.entries).find(m=>m.key===k)).map(m=>({...m,label:tileLabel(m)}));
    const charts=overviewCharts(series,lead,sets,index,ui,choose);
    const locations=findingAnalysis(windows,selection,index,program);
    const evidence=weeklyEvidence(windows,selection,index);
    const plan=coaching(series,index,program,individual,evidence,locations);
    // Keep the detailed numerical breakdown available below the prioritized advice.
    const {good,check}=insights(series,index,program,individual);
    const synthesis=guidance(plan,[...good,...locations.good,...check,...locations.check],index);
    const action=synthesis.querySelector('.gt-next');
    const jump=h('button',{type:'button',class:'gt-first',onclick:()=>{
      action.focus({preventScroll:true});action.scrollIntoView({block:'start'});
    }},h('span',{text:'먼저 해 볼 일'}),h('strong',{text:plan.plans[0].title}),h('span',{text:'실행안 보기 ↓'}));
    const weekly=rhythm(evidence,program,index,individual,series[0]);
    const history=h('div',{class:'growth-card trend-history'},h('h3',{text:'여섯 기간 비교'}),
      h('p',{class:'muted',text:'표를 옆으로 밀면 이전 기간까지 볼 수 있습니다.'}),
      h('p',{class:'muted',text:'—는 기록 또는 분모가 없는 경우입니다. 0은 해당 범위에 기록된 건수가 0인 경우입니다.'}),
      sets.map(({title,entries})=>h('section',{},h('h4',{text:title}),
        grid(title,[{label:'지표',key:'label'},...windows.map((win,i)=>({label:offsets[i],render:m=>format(value(series[i],m.key),m.unit)}))],entries,index+2))),
      h('details',{},h('summary',{text:'산정 기준과 비교 날짜'}),windows.map((win,i)=>h('p',{text:offsets[i]+' · '+dates(win)})),
        h('p',{text:'상태가 기록된 인원 중 적극 활동·전도비 후원·소극 활동을 한 번이라도 기록한 사람을 참여로 봅니다. 참여 연인원은 한 사람의 하루를 한 번 셉니다.'}),
        h('p',{text:'활동시간은 시작일 기준으로 명부가 연결된 사람마다 겹친 구간을 합칩니다. 사후보고는 주관·참여 보고서를 한 번씩 세고 개인 찾기만 합산합니다. 단계 실적과 더하지 않습니다.'}),
        h('p',{text:'각 단계는 도달일 기준으로 독립 집계합니다. 기록 누락이나 입력 지연이 있으면 수치가 낮게 보일 수 있습니다.'})));
    const compare=groups.size<2||selection!==null?null:h('section',{class:'growth-card trend-history'},
      h('h3',{text:profile.unit+'별 비교 · '+offsets[index]+' 대비'}),
      h('p',{class:'muted',text:'이름을 선택하면 해당 '+profile.unit+'의 상세 분석이 열립니다.'}),
      grid(profile.unit+'별 변화',[{label:profile.unit,render:([id,name])=>h('button',{class:'report-group-link',type:'button',text:name,
        onclick:()=>{if(!openGroup(id)){selection=id;render();header.focus({preventScroll:true});header.scrollIntoView({block:'start'});}}})},
        ...lead.map(({key,label,unit})=>({label,render:([id])=>{
          const current=value(values[0].get(id),key);
          return h('div',{},format(current,unit),h('br'),change(current,value(values[index].get(id),key),unit));
        }}))],[...groups]));
    const places=h('section',{class:'growth-card trend-history trend-sites'},h('h3',{text:locations.title}));
    if(locations.empty){
      places.append(h('p',{class:'muted',text:'여섯 기간에 찾기 기록이 없어 장소·요일·시간대별 분포를 비교할 수 없습니다.'}));
    }else{
      if(locations.total)places.append(h('div',{class:'trend-peaks'},['장소','요일','시간대'].map((label,i)=>
        h('div',{},h('small',{text:'최다 '+label}),h('strong',{text:locations.peaks[i]||'입력 없음'})))));
      for(const text of locations.note)places.append(h('p',{text}));
      const chart=h('div',{class:'trend-site-grid'}), tabs=[['place','장소별'],['weekday','요일별'],['hour','시간대별'],['slot','조합별']];
      const switches=tabs.map(([key,text])=>h('button',{type:'button',text,onclick:()=>{ui.dimension=dimension=key;showDistribution();}}));
      const showDistribution=()=>{
        switches.forEach((b,i)=>b.setAttribute('aria-pressed',String(tabs[i][0]===dimension)));
        const name={place:'장소',weekday:'요일',hour:'시간대',slot:'장소 · 요일 · 시간대'}[dimension];
        const people=program==='classData'&&dimension==='slot'&&selection!==null;
        const columns=[{label:name,key:'label'}, {label:offsets[index]+' 대비',render:r=>change(r.counts[0],r.counts[index],'건')},
          ...offsets.map((label,i)=>({label,render:r=>format(r.counts[i])+(people&&r.counts[i]?' · '+r.people[i]+'명':'')}))];
        const rows=locations.dimensions[dimension];
        const bars=pairedBars(rows.filter(r=>r.known),index,'건');
        chart.replaceChildren(...(bars?[bars]:[]),grid('찾기 '+name+' 분포',columns,rows,index+3));
        if(people)chart.append(h('p',{class:'muted',text:'인원은 같은 장소·요일·시간대에 찾기를 기록한 인도자 중 명부에 연결된 사람을 한 번씩 셉니다.'}));
      };
      showDistribution();
      places.append(h('div',{class:'growth-period',role:'group','aria-label':'찾기 분포'},switches),chart,
        h('p',{class:'muted',text:'찾은 날과 1시간 단위로 집계합니다. 찾기 기록이 없는 기간은 —로 표시합니다. 장소와 시간대별 활동량이 달라 건수만으로 효율을 판단할 수 없습니다.'}));
    }
    if(compare){
      const options=metricsFor(program,data.metrics,program==='memberData').flatMap(set=>set.entries);
      const metric=select(options.map(m=>[m.key,m.label]),ui.compare||lead[0].key,{'aria-label':profile.unit+'별 비교 지표'});
      const chart=h('div',{class:'gt-group-bars'});
      const draw=()=>{
        const target=options.find(m=>m.key===metric.value)||options[0];
        ui.compare=target.key;
        const bars=pairedBars([...groups].map(([id,name])=>({label:name,
          counts:values.map(v=>value(v.get(id),target.key))})),index,target.unit);
        chart.replaceChildren(bars||h('p',{class:'muted',text:'이 지표로 비교할 기록이 없습니다.'}));
      };
      metric.addEventListener('change',draw);
      draw();
      const title=compare.querySelector('h3');
      compare.prepend(h('div',{class:'growth-heading gt-graph-head'},title,metric),chart);
    }
    clear(body).append(charts,jump,weekly,synthesis,places,...(compare?[compare]:[]),history);
  }
  render();
  return h('div',{class:'growth-report trend-report'},header,body);
}

function grid(label,columns,rows,highlight){
  const wrap=table(columns,rows);
  wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',label);
  if(highlight)for(const row of wrap.querySelectorAll('tr'))row.cells[highlight-1].classList.add('trend-highlight');
  return wrap;
}
