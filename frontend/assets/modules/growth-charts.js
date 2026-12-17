import { h, select } from '../js/ui.js';
import { offsets, value, format, difference } from './growth-insights.js';
import { median } from './growth-plan.js';

const ticks=['기준','1주','2주','1개월','2개월','3개월'];
const order=[5,4,3,2,1,0];
const compact=(n,u)=>n==null?'—':u==='분'&&n>=60?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):String(n);
const width=(n,max)=>Math.max(0,Math.min(100,(n||0)*100/max));
const style=(el,styles)=>{Object.assign(el.style,styles);return el;};
const small=text=>h('small',{text});
function comparison(nums,i,unit){
  const {text,delta}=difference(nums[0],nums[i],unit);
  return h('strong',{'data-growth':!delta?'steady':delta>0?'up':'down',text});
}

// Each point is one seven-day sample. No interpolation across an absent sample.
function lineChart(nums,unit,index,choose){
  const max=Math.max(1,...nums.filter(Number.isFinite)), y=n=>81-width(n,max)*.64;
  const x=i=>(5.5-i)*100/6;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 100');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',order.map(i=>nums[i]==null?'':(nums[i+1]==null?'M':'L')+x(i)+' '+y(nums[i])).join(' '));
  path.setAttribute('vector-effect','non-scaling-stroke');
  svg.append(path);
  const known=nums.slice(1).filter(Number.isFinite);
  const mid=known.length>=2?median(known):null;
  const chart=h('div',{class:'gt-line',role:'group','aria-label':'과거부터 현재까지의 추이. 이전 시점을 눌러 비교할 수 있습니다.'},
    mid!=null?style(h('i',{class:'gt-median'}),{top:y(mid)+'%'}):null,svg,
    order.map(i=>{
      const n=nums[i], label=offsets[i]+' '+(n==null?'기록 없음':format(n,unit));
      return h(i?'button':'div',{class:'gt-point',type:i?'button':null,title:label,'aria-label':label,
        'data-now':i===0?'yes':null,'aria-pressed':i?String(index===i):null,onclick:i?()=>choose(i):null},
        style(h('span',{class:'gt-coordinate'},h('b',{text:compact(n,unit)}),n==null?null:h('i')),{top:y(n)+'%'}),
        small(i?ticks[i]+' 전':ticks[i]));
    }));
  return h('div',{},chart,h('div',{class:'gt-axis-note','aria-live':'polite'},
    mid!=null?h('span',{class:'gt-reference',text:'이전 '+known.length+'개 기간 중앙값 '+format(unit==='분'?Math.round(mid):Math.round(mid*10)/10,unit)}):small('중앙값은 이전 기록 2개부터 표시합니다.'),
    small('시점별 7일 · '+(unit==='분'?'1시간 미만은 분':unit))));
}

export function overviewCharts(series,lead,sets,index,ui,choose){
  const all=sets.flatMap(s=>s.entries);
  const chart=h('section',{class:'growth-card gt-graph'});
  const panel=h('div',{class:'gt-main-plot'});
  const first=lead.find(m=>series.some(v=>value(v,m.key)>0))||lead[0];
  const choices=select(all.map(m=>[m.key,m.label]),ui.metric||first.key,{'aria-label':'그래프 지표'});
  const matrix=h('section',{class:'growth-card gt-map'},h('div',{class:'growth-heading'},
    h('h3',{text:'한눈에 보는 변화'}),small('지표를 눌러 추이를 확인하세요.')),
    h('div',{class:'gt-row gt-scale'},small('지표'),order.map(i=>small(ticks[i]))));
  const buttons=lead.map(m=>{
    const nums=series.map(v=>value(v,m.key));
    const max=Math.max(1,...nums);
    return h('button',{class:'gt-row trend-tile',type:'button',onclick:()=>draw(m.key)},
      h('span',{},h('b',{text:m.label}),comparison(nums,index,m.unit)),
      order.map(i=>{
        const n=nums[i];
        return style(h('span',{'data-sample':i===index?'prior':i===0?'now':'other',title:offsets[i]+' '+format(n,m.unit),
          'aria-label':offsets[i]+' '+format(n,m.unit),text:compact(n,m.unit)}),
          {backgroundColor:'color-mix(in srgb,var(--growth-current) '+(n==null?0:4+width(n,max)*.23)+'%,var(--panel))'});
      }));
  });
  matrix.append(...buttons,small('같은 행에서 색이 진할수록 값이 큽니다. —는 기록이나 분모가 없는 경우입니다.'));
  chart.append(h('div',{class:'growth-heading'},h('h3',{text:'성장 추이'}),choices),panel);
  function draw(key){
    const metric=all.find(m=>m.key===key)||first;
    ui.metric=choices.value=metric.key;
    const nums=series.map(v=>value(v,metric.key));
    const max=Math.max(...nums.filter(Number.isFinite));
    const best=order.filter(i=>nums[i]===max);
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(lead[i].key===metric.key)));
    panel.replaceChildren(h('div',{class:'gt-headline','aria-live':'polite'},
      h('div',{},small('기준 7일'),h('strong',{text:format(nums[0],metric.unit)})),
      h('div',{},small(offsets[index]+' '+format(nums[index],metric.unit)),comparison(nums,index,metric.unit)),
      h('div',{},small('최고 기록'),h('b',{text:best.length?format(max,metric.unit):'—'}))),
      lineChart(nums,metric.unit,index,choose));
  }
  choices.addEventListener('change',()=>draw(choices.value));
  draw(ui.metric);
  return h('div',{class:'gt-overview'},chart,matrix);
}

const stacked=(label,segments)=>{
  const total=segments.reduce((n,[,v])=>n+v,0);
  return h('section',{class:'gt-stack'},h('h4',{text:label}),
    total?h('div',{class:'gt-track','aria-hidden':'true'},segments.map(([,v],i)=>style(h('i',{'data-part':i}),{width:width(v,total)+'%'}))):null,
    h('div',{class:'gt-segments'},segments.map(([text,v],i)=>h('span',{'data-part':i},text,h('b',{text:format(v,'명')})))));
};

export function rhythm(evidence,program,index,individual,now){
  const {days,movement:m}=evidence, cls=program==='classData';
  const title=individual?'나의 요일별 활동':cls?'반원 참여와 역할 분담':program==='regionData'?'구역 참여의 변화':'개인별 참여 현황';
  const box=h('section',{class:'growth-card gt-rhythm'},h('div',{class:'growth-heading'},h('h3',{text:title}),small(offsets[index]+'과 기준 7일 비교')));
  const parts=h('div',{class:'gt-breakdown'});
  if(!individual&&m){
    parts.append(stacked('두 기간 모두 상태가 기록된 '+(m.continued+m.started+m.paused+m.inactive)+'명',
      [['참여 유지',m.continued],['비활동 → 참여',m.started],['참여 → 비활동',m.paused],['비활동 유지',m.inactive]]));
  }
  if(!individual&&now?.logs){
    parts.append(cls?stacked('이번 반 활동의 반복 참여',[['이틀 이상',now.repeat],['하루만',now.active-now.repeat],['비활동',now.logged-now.active]]):
      stacked('기준 7일의 참여 구성',[['적극 활동',now.proactive],['그 외 참여',now.active-now.proactive],['비활동',now.logged-now.active]]));
  }
  if(parts.childElementCount)box.append(parts);
  const rows=[['active',individual?'참여':'참여자','명'],['minutes','활동시간','분'],['reports','사후보고','건'],['findings','찾B','건']];
  const daysGrid=h('div',{class:'gt-week'},h('div',{class:'gt-week-row gt-week-head'},small('요일'),
    days[0].map(d=>h('b',{text:d.name[0]}))));
  for(const [key,title,unit] of rows){
    const nowDays=days[0],prior=days[index];
    const max=Math.max(1,...nowDays.map(d=>d[key]));
    const show=n=>individual&&key==='active'&&n!=null?(n?'참여':'쉼'):compact(n,unit);
    daysGrid.append(h('div',{class:'gt-week-row'},small(title),nowDays.map((d,i)=>{
      const n=now?d[key]:null,p=evidence.hasPrior?prior[i][key]:null;
      return style(h('div',{title:d.name+' '+title+' · '+offsets[index]+' '+format(p,unit)+' → '+format(n,unit)},
        h('b',{text:show(n)}),small(show(p))),{backgroundColor:'color-mix(in srgb,var(--growth-up) '+(width(n,max)*.18)+'%,var(--panel))'});
    })));
  }
  box.append(daysGrid,small('윗줄은 기준 7일, 아랫줄은 '+offsets[index]+'입니다. 활동시간이 1시간 이상이면 시와 분으로, 1시간 미만은 분으로 표시합니다.'));
  return box;
}

// Compare two real counts on one scale. Keep exact values alongside the bars.
export function pairedBars(rows,index,unit,limit=5) {
  const visible=rows.filter(r=>r.counts[0]!=null||r.counts[index]!=null)
    .sort((a,b)=>Math.max(b.counts[0],b.counts[index])-Math.max(a.counts[0],a.counts[index])).slice(0,limit);
  if(!visible.length)return null;
  const max=Math.max(1,...visible.flatMap(r=>[r.counts[0],r.counts[index]]));
  return h('div',{class:'gt-bars'},h('div',{class:'growth-legend'},
      h('span',{text:offsets[index]}),h('span',{class:'gt-now-key',text:'기준 7일'}),small('두 기간 중 큰 값 기준 상위 '+visible.length+'개')),
    visible.map(r=>h('div',{class:'gt-bar-row'},h('div',{},h('b',{text:r.label}),comparison(r.counts,index,unit)),
      h('div',{},[index,0].map(i=>h('div',{class:'gt-bar','data-current':i===0?'yes':null},
        h('span',{},style(h('i'),{width:width(r.counts[i],max)+'%'})),h('b',{text:format(r.counts[i],unit)})))))));
}
