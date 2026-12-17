import {value,format,offsets} from './growth-insights.js';

const weekdays = ['월','화','수','목','금','토','일'];
const inScope = (row,id) => (row.selection??null)===id;

export function weeklyEvidence(windows,selection,index) {
  const pick = w => {
    const days = (w.byDay||[]).filter(d=>inScope(d,selection));
    const slots = (w.patterns||[]).filter(s=>inScope(s,selection));
    return weekdays.map((name,i)=>{
      const work=days.find(d=>d.weekday===i+1);
      return {name:name+'요일',active:work?.logged?work.active:null,minutes:work?.minutes||null,
        reports:work?.reports||0,findings:slots.filter(s=>s.weekday===i+1).reduce((n,s)=>n+s.count,0)};
    });
  };
  const prior=windows[index];
  const hasPrior=selection==null?prior.rows.length>0:prior.rows.some(row=>inScope(row,selection));
  return {hasPrior,days:windows.map(pick),movement:windows[index].participationChanges?.find(s=>inScope(s,selection))};
}

export function median(values) {
  const known=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!known.length)return null;
  const mid=Math.floor(known.length/2);
  return (known[mid]+known[known.length-1-mid])/2;
}

const stages=[
  ['findings','찾B','새로 찾은 대상자 중 다음 만남을 논의할 수 있는 건을 골라 가능한 날짜를 정리하세요.'],
  ['manpik','만픽','약속을 정한 건마다 일정이 확정됐는지, 다시 정할 필요가 있는지 구분하세요.'],
  ['findA','찾A','만픽 이후 다음 만남이 정해지지 않은 건을 골라 담당자와 가능한 일정을 확인하세요.'],
  ['habB','합B','찾A 이후 확인이 필요한 조건 한 가지를 사후보고에 남기세요.'],
  ['habA','합A','합B 이후 보류 중인 사유와 다시 확인할 날짜를 담당자와 정하세요.'],
  ['youngTta','영따','합A 이후 다음 단계로 가기 위해 필요한 준비와 담당자를 정하세요.'],
  ['bokshin','복음방','영따 이후 첫 모임 일정과 준비 여부를 점검하세요.'],
  ['cardReceived','신카접수','복음방 진행 건에서 신청 안내와 접수 확인이 필요한 항목을 구분하세요.'],
  ['centerRegistered','센터등록','접수 이후 등록 일정과 미확인 사항을 담당자와 정리하세요.'],
];

// An observation has supporting evidence and a concrete interpretation. Proposed targets are never stored as facts.
export function coaching(series,index,program,individual,evidence,locations) {
  const [now]=series, prior=series[index], ref=offsets[index], {days,movement:m}=evidence;
  const region=program==='regionData', cls=program==='classData';
  const strengths=[],risks=[],plans=[];
  function observe(list,title,proof,meaning){list.push({title,proof,meaning});}
  function plan(priority,title,task,measure){plans.push({priority,title,task,measure});}
  function result(){
    const ranked=plans.sort((a,b)=>b.priority-a.priority);
    return {strengths,risks,plans:ranked.slice(0,3)};
  }
  if(!now){
    observe(risks,'기준 기간을 먼저 확인하세요','기준 7일에 업무 기록이 없습니다.','기록이 없으면 활동 여부나 성과의 하락을 판단할 수 없습니다.');
    plan(10,'비교할 자료 확보','최근 활동한 하루의 일보, 활동 시작·종료 시간과 사후보고가 같은 날짜에 저장됐는지 확인하세요.',
      '기준일을 옮겨 기록이 있는 두 기간에서 다시 비교하세요.');
    return result();
  }
  const compare=(key,unit='건')=>format(value(prior,key),unit)+' → '+format(value(now,key),unit);
  const leadDay=[...days[0]].filter(d=>d.active>0).sort((a,b)=>b.active-a.active)[0];
  const lostDays=days[0].filter((d,i)=>d.active===0&&days[index][i].active>0);
  const session=locations.candidate;
  const primary = region?['participation','참여율','%']:cls?['repeat','이틀 이상 참여','명']:
    individual?['activeDays','참여일','일']:['activeDays','참여 연인원','명·일'];
  const [key,label,unit]=primary;
  const sample=series.map(row=>value(row,key));
  const prevValues=sample.slice(1).filter(Number.isFinite);
  const typical=median(prevValues);
  if(sample[0]!=null&&prevValues.length>=2){
    const recent=sample.slice(0,3);
    const streak=recent.every(Number.isFinite)&&(recent[0]>recent[1]&&recent[1]>recent[2]?1:recent[0]<recent[1]&&recent[1]<recent[2]?-1:0);
    if(streak){
      observe(streak>0?strengths:risks,label+(streak>0?' 2주 연속 증가':' 2주 연속 감소'),
        '2주 전부터 '+recent.reverse().map(n=>format(n,unit)).join(' → '),
        '이전 '+prevValues.length+'개 기간의 중앙값은 '+format(Math.round(typical*10)/10,unit)+'입니다. '+
        (streak>0?'두 주에 공통으로 유지했던 요일과 준비 방식을 다음 주에도 이어가세요.':'이번 한 주의 변동으로 끝나지 않았습니다. 다음 활동 전에 빠진 일정과 상태 기록을 먼저 대조하세요.'));
    }else if(prevValues.length>=3&&sample[0]!==typical){
      const higher=sample[0]>typical;
      observe(higher?strengths:risks,label+'의 평소 수준과 차이',
        '이전 '+prevValues.length+'개 기간 중앙값 '+format(Math.round(typical*10)/10,unit)+' · 현재 '+format(sample[0],unit),
        higher?'이전 기록의 중앙값보다 높습니다. 이번 활동에서 다시 적용할 수 있는 조건 하나를 정해 두세요.':'이전 기록의 중앙값보다 낮습니다. 특정 요일의 일정 변경이나 입력 차이가 있었는지 살펴보세요.');
    }
  }
  if(!prior)observe(risks,'비교 기간 기록이 없습니다',ref+'의 기록이 없습니다.','이번 기록을 출발점으로 삼고, 다른 비교 시점을 선택해 변화를 확인하세요.');
  if(!now.logs||now.logDays<7||prior&&(!prior.logs||prior.logDays!==now.logDays)){
    observe(risks,'활동 상태 입력일 확인',`기준 ${now.logDays||0}일${prior?' · '+ref+' '+(prior.logDays||0)+'일':''}`,
      '기록일이 적으면 참여일과 참여 인원도 작게 보일 수 있습니다. 비활동으로 입력한 날과 입력이 없는 날을 구분하세요.');
    if(!now.logs||now.logDays<4)plan(110,'입력 공백 먼저 확인','일보의 활동 상태를 열어 입력이 빠진 날짜와 실제 쉰 날짜를 구분하세요. 확인된 내용만 보완하세요.',
      '다음 비교 때 두 기간의 상태 기록일 수가 비슷한지 먼저 확인하세요.');
  }
  if(region){
    if(m){
      const before=m.continued+m.paused,common=before+m.started+m.inactive;
      if(m.continued)observe(strengths,'두 기간에 모두 참여한 인원',`${ref} 참여자 ${before}명 중 ${m.continued}명 · ${Math.round(100*m.continued/before)}%`,
        '양쪽에 기록이 있는 사람만 비교했습니다. 이들이 참여한 일정 중 다시 가능한 시간을 확인해 고정 일정 하나를 유지해 보세요.');
      if(m.started)observe(strengths,'비활동에서 참여로 바뀐 인원',`두 기간에 기록된 ${common}명 중 ${m.started}명`,
        '다시 참여하기 쉬웠던 시간과 동행 방식이 무엇이었는지 확인해 다음 일정에도 반영하세요.');
      if(m.paused){
        observe(risks,'이전 참여자의 이번 활동 공백',`${ref} 참여자 ${before}명 중 ${m.paused}명이 이번에는 비활동으로만 기록됐습니다.`,
          m.started>=m.paused?'새로 참여한 인원 때문에 전체 참여 인원만 보면 이 변화를 놓치기 쉽습니다.':'이전 일정과 이번 일정의 차이를 확인하고 다시 참여할 수 있는 시간을 먼저 찾으세요.');
        plan(101,'다시 참여할 일정 한 번 만들기',`담당자가 이번에 쉰 ${m.paused}명의 가능한 시간을 확인하세요. ${leadDay?leadDay.name+'에 참여 기록이 있는 사람과':'기존 참여자와'} 짧게 동행할 수 있는 일정 하나를 제안하세요.`,
          '다음 주에 1주 전과 비교해 이번에 쉰 사람 중 한 명 이상이 다시 참여했는지 확인하세요.');
      }
    }
    if(prior?.logs&&now.logs&&now.active<prior.active&&now.workMinutes>=prior.workMinutes&&now.workMinutes){
      observe(risks,'참여 인원은 줄고 총시간은 유지됐습니다','참여 '+compare('active','명')+' · 활동 '+compare('workMinutes','분'),
        '소수에게 시간이 몰렸을 수 있습니다. 시간 기록 인원과 실제 역할 분담을 함께 점검하세요.');
      plan(97,'구역 일정에 짧은 교대 추가','가장 긴 일정을 두 구간으로 나눠 각 반에서 가능한 구간을 선택하게 하세요. 담당자는 구간별 참여자를 따로 확인하세요.',
        `이번 참여 ${now.active}명을 기준으로 다음 주 참여 인원과 시간 기록 인원이 함께 늘었는지 확인하세요.`);
    }
    if(prior?.logs&&now.logs&&value(now,'participation')>value(prior,'participation'))
      observe(strengths,'기록 인원 중 참여 비율 상승',compare('participation','%')+` · 현재 ${now.active}/${now.logged}명`,
        now.active>prior.active?'비율과 실제 참여 인원이 함께 늘었습니다. 반별로 참여하기 좋았던 일정을 하나씩 모아 보세요.':'기록 인원도 달라졌습니다. 참여자 수와 두 기간에 함께 기록된 인원의 변화를 구분해 보세요.');
  }else if(cls){
    const once=now.active-now.repeat;
    if(now.repeat){
      observe(strengths,'이틀 이상 활동한 반원',`참여 ${now.active}명 중 ${now.repeat}명이 이틀 이상 참여 · ${format(value(now,'repeatRate'),'%')}`,
        leadDay?leadDay.name+'의 참여 인원이 '+leadDay.active+'명으로 가장 많았습니다. 다시 모일 수 있는 시간을 이날 먼저 물어보세요.':'반복 참여자가 함께할 수 있는 다음 활동 날짜를 먼저 정하세요.');
    }
    if(once>0){
      observe(risks,'하루만 참여한 반원의 다음 일정',`${once}명이 하루 참여${prior?.logs?' · 이틀 이상 참여 '+compare('repeat','명'):''}`,
        '참여자 수와 반복 참여는 다르게 움직일 수 있습니다. 첫 활동을 마칠 때 다음 약속을 잡을 수 있었는지 확인하세요.');
      plan(99,'두 번째 참여 기회 만들기',`하루만 참여한 ${once}명에게 두 날짜를 제안하세요. ${session?session+'을 첫 후보로 두고 ':''}첫 활동이 끝나기 전에 다음 동행자와 날짜를 정하세요.`,
        `다음 7일에 이틀 이상 참여를 ${now.repeat}명에서 ${now.repeat+1}명으로 늘릴 수 있는지 확인하세요.`);
    }
    if(now.timedPeople>1&&value(now,'concentration')>50){
      observe(risks,'활동시간이 한 사람에게 집중됐습니다',`${now.timedPeople}명 중 한 명이 ${format(now.largestMinutes,'분')} · 전체의 ${format(value(now,'concentration'),'%')}`,
        '전체 시간이 증가해도 부담이 나뉘었다고 보기 어렵습니다. 시간 누락 여부를 확인한 뒤 교대할 구간을 찾으세요.');
      plan(96,'역할과 시간 분산','다음 활동 한 번은 준비와 진행을 서로 다른 반원이 맡고, 기존 주관자는 한 구간만 지원하도록 조정해 보세요.',
        `반 전체 ${format(now.workMinutes,'분')}을 참고해 활동시간이 줄지 않으면서 최다 참여자 비중이 내려가는지 확인하세요.`);
    }
    if(now.leaders>=2)observe(strengths,'주관 경험의 분산',`${now.leaders}명이 사후보고 ${now.led}건을 주관했습니다.`,
      '주관자별로 준비 과정에서 도움이 된 점을 하나씩 정리해 다음 주관자가 이어받도록 하세요.');
    else if(now.reports>1&&now.leaders===1){
      observe(risks,'주관을 맡은 사람이 한 명입니다',`사후보고 ${now.reports}건 · 주관자 1명`,'시간과 진행 준비가 같은 사람에게 계속 쏠리는지 확인하세요.');
      plan(88,'주관 순서 정하기','참여 보고를 해 본 반원 한 명과 다음 활동을 함께 준비하고 실제 진행과 보고 역할을 나눠 보세요.',
        '다음 기간에 주관한 반원이 두 명 이상인지 확인하세요.');
    }
  }else if(individual){
    const avg=now.timeDays&&now.workMinutes?Math.round(now.workMinutes/now.timeDays):null;
    const usual=prevValues.length>=2?typical:null;
    const regular=days[0].filter(d=>d.active>0).map(d=>({name:d.name,count:days.filter(w=>w.some(x=>x.name===d.name&&x.active>0)).length}))
      .sort((a,b)=>b.count-a.count)[0];
    if(regular?.count>1)observe(strengths,regular.name+'에 반복된 참여',`여섯 기간 중 ${regular.count}개 기간에 참여했습니다.`,
      '다음 주에도 가능한 시간인지 확인하고 이 요일을 먼저 일정에 남겨 두세요.');
    if(now.activeDays&&usual!=null&&now.activeDays===usual)
      observe(strengths,'평소 참여일을 지켰습니다',`이전 기간 중앙값 ${usual}일 · 이번 ${now.activeDays}일`,
        avg?'시간을 남긴 날은 하루 평균 '+format(avg,'분')+'입니다. 다음 일정의 길이를 정할 때 활용하세요.':'자주 참여한 요일과 시간을 함께 기록해 유지하기 쉬운 조건을 찾으세요.');
    if(lostDays.length){
      const day=lostDays[0].name;
      observe(risks,'참여가 끊긴 요일',lostDays.map(d=>d.name).join(' · '),ref+'에는 참여가 있었고 이번에는 비활동으로 기록됐습니다. 일정이 다른 요일로 옮겨갔는지도 확인하세요.');
      if(prior&&now.activeDays<prior.activeDays)plan(99,day+' 일정 회복',`다음 ${day}에 ${avg?format(Math.max(5,Math.round(avg/10)*5),'분'):'짧은 시간'}을 먼저 확보하세요. 어렵다면 같은 주에 가능한 대체 날짜를 하나 정해 두세요.`,
        `다음 7일의 참여일을 ${now.activeDays}일에서 ${now.activeDays+1}일로 늘릴 수 있는지 확인하세요.`);
    }
    if(now.timeDays&&prior?.timeDays&&now.timeDays<prior.timeDays&&now.workMinutes>=prior.workMinutes)
      observe(risks,'활동시간이 더 적은 날에 몰렸습니다','시간 기록일 '+compare('timeDays','일')+' · 총 '+compare('workMinutes','분'),
        '다음에는 긴 일정 하나를 짧은 두 번으로 나눠 참여일과 사후보고의 변화를 비교하세요.');
  }else{
    observe(risks,'개인별 차이를 확인하세요','현재 여러 사람의 합계입니다.','한 사람을 선택하면 쉬었던 요일과 평소 참여일, 본인에게 반복된 찾기 조건을 확인할 수 있습니다.');
  }
  if(prior&&now.workMinutes&&prior.workMinutes&&now.workMinutes>prior.workMinutes&&value(now,'findings')<value(prior,'findings')){
    observe(risks,'시간이 늘어난 만큼 찾기가 이어지지 않았습니다',compare('workMinutes','분')+' · 찾B '+compare('findings'),
      '활동의 종류가 다르거나 찾기가 기록된 시간대가 달라졌을 수 있습니다. 전체 시간을 더 늘리기 전에 같은 종류의 활동끼리 비교하세요.');
  }
  if(now.reports&&(!prior||now.reports>=prior.reports)){
    const proof=prior?compare('reports'):format(now.reports);
    observe(strengths,'사후보고가 이어지고 있습니다',`${proof} · 주관 ${now.led||0}건 · 참여 ${now.reports-(now.led||0)}건`,
      now.reportedFindings?'개인 찾기가 기록된 보고서 한 건을 골라 어떤 준비와 장소가 도움이 됐는지 다음 활동 전에 공유하세요.':'다음 보고에는 장소와 시도한 방법, 다시 바꿔 볼 점을 한 가지씩 남겨보세요.');
  }
  const gaps=days[0].filter(d=>d.minutes&&!d.reports);
  if(gaps.length||prior?.reports>value(now,'reports')){
    observe(risks,'사후보고 대상 확인',gaps.length?gaps.map(d=>d.name).join(' · ')+'에 시간 기록만 있고 사후보고는 없습니다.':'사후보고 '+compare('reports'),
      '수기 활동 등 보고 대상이 아닌 경우도 있습니다. 활동 일정과 보고 날짜를 먼저 대조하세요.');
    plan(85,'활동 직후 보고 시간 확보',`${gaps.length?gaps[0].name+'의 활동부터 ':''}보고 대상인지 확인하세요. 다음 활동은 마치기 5분 전에 주관·참여 보고를 구분해 개인 찾기 건수와 다음 약속을 정리하세요.`,
      '보고가 필요한 활동 중 당일 완료한 건과 미완료 건을 대조하세요.');
  }
  if(prior){
    const changed=stages.map(([key,name,task])=>({key,name,task,diff:value(now,key)-value(prior,key)})).sort((a,b)=>b.diff-a.diff);
    const up=changed[0], down=changed.at(-1);
    if(up.diff>0)observe(strengths,up.name+' 도달 증가',ref+' 대비 '+compare(up.key),
      '해당 기간에 이 단계에 도달한 사례 한 건을 골라 직전 활동과 다음 약속 사이에 무엇을 했는지 남겨보세요.');
    if(down.diff<0){
      observe(risks,down.name+' 도달 감소',ref+' 대비 '+compare(down.key),
        '단계마다 도달일과 대상자가 다릅니다. 진행 중인 건의 다음 약속과 입력 지연 여부를 먼저 확인하세요.');
      plan(down.key==='findings'?65:89,down.name+' 진행 점검',down.task,
        `7일 뒤 약속이 정해진 건과 실제 ${down.name} 도달 건을 따로 확인하세요. 이번 도달은 ${format(value(now,down.key))}입니다.`);
    }
  }
  if(!strengths.length&&now.proactiveDays>0){
    observe(strengths,'적극 활동 기록',format(now.proactiveDays,individual?'일':'명·일'),
      '적극 활동이 가능했던 날의 준비 방식과 동행 여부를 기록해 다음 일정에서도 활용하세요.');
  }
  if(session){
    if(cls)plan(94,'반 동행 일정 정하기',locations.actions[0],
      '다음 주 조합별 표에서 같은 조건에 찾기를 기록한 인도자 수를 확인하고, 함께한 반원이 다시 참여했는지도 살펴보세요.');
    else plan(94,region?'같은 시간대에 장소 비교하기':'찾기가 있었던 조건 다시 시도하기',locations.actions[0],
      '활동시간과 방법을 일정하게 맞추고 장소·요일·시간대와 찾기 건수를 남기세요. 이전 기록과 비교해 같은 조건에서 결과가 반복되는지 확인하세요.');
  }else if(locations.actions.length)plan(73,'찾기 조건 기록',locations.actions[0],'다음 7일의 장소·시간 미입력 건수가 줄었는지 확인하세요.');
  if(!plans.length||(now.logs&&plans.length<2)){
    plan(50,region?'구역 일정 한 번 고정하기':cls?'반원 간 준비 공유하기':individual?'반복 가능한 일정 정하기':'개인별 일정 확인하기',
      region?`${leadDay?leadDay.name+'에 '+leadDay.active+'명이 참여했습니다. ':''}반별로 가능한 시간 하나씩을 받아 겹치는 시간에 짧은 공동 활동을 잡으세요.`:
      cls?'반원 한 명씩 다음 활동에서 맡을 준비나 보고 역할을 하나 정하고 종료 후 역할을 바꿀 부분을 확인하세요.':
      individual?'이번 주에 가능했던 요일 하나를 정하고 다음 7일의 활동 시간과 사후보고 시간을 함께 잡아 두세요.':'개인을 선택하고 참여가 반복된 요일과 빠진 요일을 확인해 다음 일정을 정하세요.',
      region?'기록 인원 중 참여율과 두 기간 연속 참여한 인원을 함께 확인하세요.':cls?'이틀 이상 참여한 인원과 주관자 수를 확인하세요.':'다음 7일 참여일과 순활동 시간을 함께 비교하세요.');
  }
  return result();
}
