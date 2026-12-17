import { h, clear, select, notice, table } from '../js/ui.js';
import { findingAnalysis } from './growth-locations.js';
import { profiles, offsets, format, value, metricsFor, difference, insights } from './growth-insights.js';

const dates = win => win.from+' ~ '+win.to.slice(win.from.slice(0,4)===win.to.slice(0,4)?5:0);
const label = (row,program) => program==='regionData'?row.district:program==='memberData'?row.group+' · '+row.district:row.group;
const tileLabel = ({key,label})=>({proactiveDays:'적극 활동',
  leaders:'사후 주관 인원',reporters:'사후보고 인원',repeat:'2일 이상 참여'}[key]||label);
const change = (a,b,unit) => {
  const {text,delta}=difference(a,b,unit);
  return h('span',{'data-growth':!delta?'steady':delta>0?'up':'down',text});
};
const item = (title,items,fallback) => h('section',{},h('h4',{text:title}),
  items.length?h('ul',{},items.map(text=>h('li',{text}))):h('p',{class:'muted',text:fallback}));

export function growthTrend(data,program){
  const profile=profiles[program], windows=[data.current,data.previous,...data.history];
  const groups=new Map(), values=windows.map(win=>new Map(win.rows.map(row=>{
    if(!groups.has(row.selection)) groups.set(row.selection,label(row,program));
    return [row.selection,row.values];
  })));
  if(!groups.size)return notice('info','여섯 기간에 확인할 업무 기록이 없습니다. 기준일이나 조회 조건을 바꿔 보세요.');
  let index=1, dimension=program==='regionData'?'place':'slot';
  const options=[...groups].map(([id,name])=>['g:'+id,name]);
  const picker=select([['','조회 범위 전체'],...options],groups.size===1?options[0][0]:'',{'aria-label':profile.unit+' 선택'});
  const body=h('div',{class:'growth-report'}), periodLabel=h('p',{class:'muted'});
  const buttons=offsets.slice(1).map((text,i)=>h('button',{type:'button',text,onclick:()=>{index=i+1;render();}}));
  const header=h('div',{class:'growth-card trend-top',tabindex:'-1'},
    h('div',{class:'growth-heading'},h('h3',{text:profile.title}),groups.size>1?picker:h('strong',{text:options[0][1]})),
    h('div',{class:'growth-period',role:'group','aria-label':'비교 시점'},buttons),periodLabel);
  function render(){
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i+1)));
    periodLabel.replaceChildren(h('span',{text:'기준 '+dates(windows[0])}),h('span',{text:offsets[index]+' '+dates(windows[index])}));
    const individual=program==='memberData'&&!!picker.value;
    const series=windows.map((win,i)=>picker.value?values[i].get(picker.value.slice(2)):win.rows.length?win.total:null);
    const sets=metricsFor(program,data.metrics,individual);
    const lead=profile.lead.map(k=>sets.flatMap(s=>s.entries).find(m=>m.key===k)).map(m=>({...m,label:tileLabel(m)}));
    const tiles=h('div',{class:'trend-tiles'},lead.map(({key,label,unit})=>{
      const nums=series.map(v=>value(v,key)), max=Math.max(1,...nums);
      const bars=nums.map((n,i)=>{
        const fill=h('i'); fill.style.height=(n||0)*100/max+'%';
        return h('span',{'data-period':i===0?'now':i===index?'prior':'','data-empty':n==null?'yes':null,
          title:offsets[i]+' '+format(n,unit)},fill);
      }).reverse();
      return h('section',{class:'growth-card trend-tile'},h('h4',{text:label}),
        h('strong',{text:format(nums[0],unit)}),h('div',{class:'trend-bars','aria-hidden':'true'},bars),
        h('div',{class:'trend-compare'},h('span',{text:offsets[index]+' '+format(nums[index],unit)}),change(nums[0],nums[index],unit)));
    }));
    const locations=findingAnalysis(windows,picker.value?picker.value.slice(2):null,index,program);
    const {good,check,actions}=insights(series,index,program,individual,locations.actions);
    good.push(...locations.good);
    check.push(...locations.check);
    const trends=lead.map(({key,label,unit})=>{
      const [today,...past]=series.map(v=>value(v,key));
      const known=past.filter(n=>n!=null);
      if(today==null||known.length<2||!known.some(n=>n!==today))return null;
      const up=known.filter(n=>today>n).length,down=known.filter(n=>today<n).length;
      const better=up>down;
      if(Math.max(up,down)<=known.length/2)return null;
      return {better,text:label+' '+format(today,unit)+' · 비교 가능한 '+known.length+'개 기간 중 '+(better?up:down)+'개보다 '+(better?'높음':'낮음')};
    }).filter(Boolean);
    const synthesis=h('section',{class:'growth-card trend-readout'},
      h('h3',{text:'최근 7일의 변화'}),
      trends.length?h('div',{class:'trend-patterns'},trends.map(t=>h('p',{'data-growth':t.better?'up':'down',text:t.text}))):
        h('p',{class:'muted',text:'여러 기간에서 일관된 방향을 확인하기 어렵습니다. 아래 표에서 기간별 수치를 확인하세요.'}),
      h('div',{class:'trend-notes'},
        item('잘하고 있는 점 · '+offsets[index]+' 대비',good,'비교 가능한 지표에서 증가가 확인되지 않았습니다.'),
        item('점검할 부분',check,'비교 가능한 지표에서 감소가 확인되지 않았습니다.'),
        item('다음 7일에 시도할 일',actions)));
    const history=h('div',{class:'growth-card trend-history'},h('h3',{text:'여섯 기간 비교'}),
      h('p',{class:'muted',text:'막대는 왼쪽부터 3개월 전, 2개월 전, 1개월 전, 2주 전, 1주 전, 기준 7일입니다. 표를 옆으로 밀면 이전 기간까지 볼 수 있습니다.'}),
      h('p',{class:'muted',text:'—는 기록 또는 분모가 없는 경우입니다. 0은 해당 범위에 기록된 건수가 0인 경우입니다.'}),
      sets.map(({title,entries})=>h('section',{},h('h4',{text:title}),
        grid(title,[{label:'지표',key:'label'},...windows.map((win,i)=>({label:offsets[i],render:m=>format(value(series[i],m.key),m.unit)}))],entries,index+2))),
      h('details',{},h('summary',{text:'산정 기준과 비교 날짜'}),windows.map((win,i)=>h('p',{text:offsets[i]+' · '+dates(win)})),
        h('p',{text:'상태가 기록된 인원 중 적극 활동·전도비 후원·소극 활동을 한 번이라도 기록한 사람을 참여로 봅니다. 참여 연인원은 한 사람의 하루를 한 번 셉니다.'}),
        h('p',{text:'활동시간은 시작일 기준으로 명부가 연결된 사람마다 겹친 구간을 합칩니다. 사후보고는 주관·참여 보고서를 한 번씩 세고 개인 찾기만 합산합니다. 단계 실적과 더하지 않습니다.'}),
        h('p',{text:'분류2와 나이는 단계별 도달과 찾기 분포에만 적용합니다. 각 단계는 도달일 기준으로 독립 집계합니다. 기록 누락이나 입력 지연이 있으면 수치가 낮게 보일 수 있습니다.'})));
    const compare=groups.size<2?null:h('section',{class:'growth-card trend-history'},
      h('h3',{text:profile.unit+'별 비교 · '+offsets[index]+' 대비'}),
      h('p',{class:'muted',text:'이름을 선택하면 해당 '+profile.unit+'의 상세 분석이 열립니다.'}),
      grid(profile.unit+'별 변화',[{label:profile.unit,render:([id,name])=>h('button',{class:'report-group-link',type:'button',text:name,
        onclick:()=>{picker.value='g:'+id;render();header.focus({preventScroll:true});header.scrollIntoView({block:'start'});}})},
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
      const switches=tabs.map(([key,text])=>h('button',{type:'button',text,onclick:()=>{dimension=key;showDistribution();}}));
      const showDistribution=()=>{
        switches.forEach((b,i)=>b.setAttribute('aria-pressed',String(tabs[i][0]===dimension)));
        const name={place:'장소',weekday:'요일',hour:'시간대',slot:'장소 · 요일 · 시간대'}[dimension];
        const people=program==='classData'&&dimension==='slot'&&picker.value;
        const columns=[{label:name,key:'label'}, {label:offsets[index]+' 대비',render:r=>change(r.counts[0],r.counts[index],'건')},
          ...offsets.map((label,i)=>({label,render:r=>format(r.counts[i])+(people&&r.counts[i]?' · '+r.people[i]+'명':'')}))];
        chart.replaceChildren(grid('찾기 '+name+' 분포',columns,locations.dimensions[dimension],index+3));
        if(people)chart.append(h('p',{class:'muted',text:'인원은 같은 장소·요일·시간대에 찾기를 기록한 인도자 중 명부에 연결된 사람을 한 번씩 셉니다.'}));
      };
      showDistribution();
      places.append(h('div',{class:'growth-period',role:'group','aria-label':'찾기 분포'},switches),chart,
        h('p',{class:'muted',text:'찾은 날과 1시간 단위로 집계합니다. 찾기 기록이 없는 기간은 —로 표시합니다. 장소와 시간대별 활동량이 달라 건수만으로 효율을 판단할 수 없습니다.'}));
    }
    clear(body).append(tiles,synthesis,places,...(compare?[compare]:[]),history);
  }
  picker.addEventListener('change',render);
  render();
  return h('div',{class:'growth-report trend-report'},header,body);
}

function grid(label,columns,rows,highlight){
  const wrap=table(columns,rows);
  wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',label);
  if(highlight)for(const row of wrap.querySelectorAll('tr'))row.cells[highlight-1].classList.add('trend-highlight');
  return wrap;
}
