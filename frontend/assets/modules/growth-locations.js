import { offsets } from './growth-insights.js';

const day = n => '월화수목금토일'[n-1]+'요일';
const hour = n => n==null?'시간 미입력':String(n).padStart(2,'0')+'시대';
const place = p => p||'장소 미입력';
const sum = items => items.reduce((n,p)=>n+p.count,0);
const changed = (r,i) => r.counts[0]-r.counts[i];
const movement = (r,i) => r.label+' '+r.counts[i]+'건 → '+r.counts[0]+'건';

export function findingAnalysis(windows,selection,index,program) {
  const cls=program==='classData', region=program==='regionData';
  const slots=windows.map(w=>(w.patterns||[]).filter(s=>(s.selection??null)===selection));
  const dimensions={place:new Map(),weekday:new Map(),hour:new Map(),slot:new Map()};
  const note=[], good=[], check=[], actions=[];
  const current=slots[0], total=sum(current);
  const model={title:region?'구역의 찾기 장소와 요일별 변화':cls?'반원들이 찾기를 기록한 장소와 시간':'개인별로 반복된 찾기 조건',
    dimensions, note, good, check, actions, total, empty:!slots.some(w=>w.length)};
  if(model.empty)return model;

  // Only an exact combination has a distinct introducer count. Never sum it across sites or hours.
  slots.forEach((items,i)=>{
    function add(type,key,label,known,s) {
      const rows=dimensions[type];
      if(!rows.has(key))rows.set(key,{label,known,counts:slots.map(w=>w.length?0:null),people:[],periods:0});
      const row=rows.get(key);
      if(!row.counts[i])row.periods++;
      row.counts[i]+=s.count;
      if(type==='slot'){ row.people[i]=s.contributors; row.site=s.place; }
    }
    for(const s of items){
      const p=place(s.place), d=day(s.weekday), h=hour(s.hour);
      add('place',s.place,p,!!s.place,s);
      add('weekday',s.weekday,d,true,s);
      add('hour',s.hour,h,s.hour!=null,s);
      add('slot',JSON.stringify([s.place,s.weekday,s.hour]),p+' · '+d+' '+h,!!s.place&&s.hour!=null,s);
    }
  });
  const byCount=(a,b)=>b.counts[0]-a.counts[0]||b.periods-a.periods||b.counts[index]-a.counts[index]||a.label.localeCompare(b.label,'ko');
  for(const [key,map] of Object.entries(dimensions)){
    dimensions[key]=[...map].sort(([x,a],[y,b])=>Number(b.known)-Number(a.known)||
      (key==='weekday'||key==='hour'?x-y:byCount(a,b))).map(([,r])=>r);
  }
  const known=key=>dimensions[key].filter(r=>r.known);
  const peaks=['place','weekday','hour'].map(key=>{
    const rows=known(key).filter(r=>r.counts[0]>0).sort(byCount);
    if(!rows.length)return null;
    const best=rows[0].counts[0], tied=rows.filter(r=>r.counts[0]===best);
    return tied.length===1?tied[0].label+' '+best+'건':tied[0].label+' 외 '+(tied.length-1)+(key==='place'?'곳':key==='weekday'?'일':'개 시간대')+' 각 '+best+'건';
  });
  model.peaks=peaks;
  const complete=known('slot'), recent=complete.filter(r=>r.counts[0]>0);
  const canCompare=total&&slots[index].length;
  const misses=sum(current.filter(s=>!s.place)), missedTimes=sum(current.filter(s=>s.hour==null));
  if(!total)note.push('기준 7일에 찾기 기록이 없습니다. 이전 기간의 분포만 표시합니다.');
  else if(misses||missedTimes)note.push('기준 '+total+'건 중 장소 미입력 '+misses+'건, 시간 미입력 '+missedTimes+'건입니다. 빠진 항목은 일정 제안에서 제외했습니다.');
  if(total&&!recent.length&&(!selection||program!=='memberData'||!complete.some(r=>r.periods>=2)))actions.push('다음 찾기부터 장소와 시간을 함께 입력해 요일별로 다시 시도할 조건을 찾아보세요.');
  if(region){
    const sites=known('place'), count=i=>sites.filter(r=>r.counts[i]>0).length;
    if(count(0)){
      const prior=canCompare&&count(index)?offsets[index]+' '+count(index)+'곳, ':'';
      note.push('찾기가 기록된 장소는 '+prior+'기준 7일 '+count(0)+'곳입니다. 장소가 확인된 '+(total-misses)+'건 중 '+sites[0].counts[0]+'건이 '+sites[0].label+'에서 나왔습니다.');
    }
    if(canCompare){
      for(const key of ['place','weekday','hour']){
        const rows=known(key).sort((a,b)=>changed(b,index)-changed(a,index));
        if(!rows.length||!rows.some(r=>r.counts[index])||!rows.some(r=>r.counts[0]))continue;
        if(changed(rows[0],index)>0)good.push('찾기 · '+movement(rows[0],index));
        if(changed(rows.at(-1),index)<0)check.push('찾기 · '+movement(rows.at(-1),index));
      }
    }
    if(recent.length){
      const main=recent[0], other=recent.find(r=>r.site!==main.site);
      model.candidate=main.label;
      actions.push(main.label+'에 구역 활동을 한 번 잡으세요. 같은 요일과 시간대에 '+(other?other.site+'에서도':'다른 장소에서도')+' 같은 방법으로 한 번 더 진행해 보세요.');
    }
  }else if(cls){
    if(selection==null)note.push('전체 분포입니다. 반을 선택하면 같은 조건에서 찾기를 기록한 반원 수와 동행 제안을 볼 수 있습니다.');
    else if(recent.length){
      const shared=recent.sort((a,b)=>b.people[0]-a.people[0]||byCount(a,b))[0];
      model.candidate=shared.label;
      const n=shared.people[0];
      note.push(shared.label+'에 찾기 '+shared.counts[0]+'건'+(n?'을 기록한 인도자는 '+n+'명입니다.':'이 있습니다. 명부에 연결된 인도자는 없습니다.'));
      if(n>=2){
        if(canCompare&&shared.people[index]>0&&n>shared.people[index])
          good.push(shared.label+'의 인도자가 '+shared.people[index]+'명에서 '+n+'명으로 늘었습니다.');
        actions.push(shared.label+'을 반 동행 후보로 두고, 경험이 있는 반원과 처음 참여하는 반원을 짝지어 보세요.');
      }else{
        actions.push(shared.label+'을 다음 반 활동 후보로 제안하고, 반원 두 명이 함께할 수 있는지 확인해 보세요.');
      }
      if(canCompare){
        const sharedCount=i=>complete.filter(r=>r.people[i]>=2).length;
        const diff=sharedCount(0)-sharedCount(index);
        if(diff)(diff>0?good:check).push('인도자 2명 이상이 찾기를 기록한 장소·요일·시간 조합 '+sharedCount(index)+'개 → '+sharedCount(0)+'개');
      }
    }
  }else if(selection==null){
    note.push('여러 사람의 합계입니다. 한 사람을 선택하면 본인에게 반복된 장소·요일·시간대를 볼 수 있습니다.');
  }else{
    const repeats=complete.filter(r=>r.periods>=2).sort((a,b)=>b.periods-a.periods||byCount(a,b));
    if(repeats.length){
      const r=repeats[0];
      model.candidate=r.label;
      note.push(r.label+' 조합은 여섯 기간 중 '+r.periods+'개 기간에 나타났습니다.'+(total?' 기준 7일에는 '+r.counts[0]+'건이었습니다.':''));
      if(canCompare&&changed(r,index)!==0)(changed(r,index)>0?good:check).push('반복한 조건 · '+movement(r,index));
      actions.push(r.label+'에 한 번 더 활동하고, 다른 요일에 같은 장소와 시간대로 한 번 더 시도해 차이를 기록해 보세요.');
    }else if(recent.length){
      note.push('두 기간 이상 반복된 장소·요일·시간 조합은 아직 없습니다.');
      model.candidate=recent[0].label;
      actions.push(recent[0].label+'에 한 번 더 시도해 같은 조건에서 찾기가 이어지는지 살펴보세요.');
    }
  }
  return model;
}
