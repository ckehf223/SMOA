// A missing record is different from a measured zero. Ratios always need their own denominator.
export const offsets = ['기준 7일','1주 전','2주 전','1개월 전','2개월 전','3개월 전'];
export const profiles = {
  regionData: {
    unit:'구역', title:'구역 참여율과 활동 성과',
    lead:['participation','proactive','workMinutes','reporters','findings','findA'],
    focus:'참여 폭', attempt:'활동 기록이 줄어든 반부터 다음 동행 가능 시간을 확인하고 구역 일정을 조정해 보세요.',
  },
  classData: {
    unit:'반', title:'반의 꾸준한 참여와 역할 분담',
    lead:['repeat','active','workMinutes','leaders','reports','findings'],
    focus:'반복 참여', attempt:'한 번 참여한 반원과 다음 활동 날짜를 미리 정하고 주관과 참여 역할을 번갈아 맡아 보세요.',
  },
  memberData: {
    unit:'개인', title:'개인 활동 습관과 단계별 성과',
    lead:['activeDays','proactiveDays','workMinutes','reports','findings','findA'],
    focus:'활동 습관', attempt:'다음 7일에 가능한 시간대를 두 개 정하고, 활동 직후 시간과 사후보고를 함께 기록해 보세요.',
  },
};
const proportion = (a,b) => b ? Math.round((a||0)*1000/b)/10 : null;
const logKeys = new Set(['active','activeDays','repeat','proactive','proactiveDays','partialDays','supportDays','logged','logDays']);
export function value(row,key) {
  if (!row) return null;
  if (key==='participation') return proportion(row.active,row.logged);
  if (key==='repeatRate') return proportion(row.repeat,row.active);
  if (key==='concentration') return proportion(row.largestMinutes,row.workMinutes);
  if (key==='joined') return row.reports ? row.reports-(row.led||0) : null;
  if (key==='reportedFindings'&&!row.reportsWithFindings) return null;
  if (key==='workMinutes'&&!row.workMinutes || logKeys.has(key)&&!row.logs) return null;
  return row[key]??0;
}
export function metricsFor(program,stages,individual) {
  const group = program!=='memberData', isClass=program==='classData';
  const sets=[];
  const add=(title,entries)=>sets.push({title,entries:entries.filter(Boolean).map(([key,label,unit='건'])=>({key,label,unit}))});
  add(profiles[program].focus,[
    !individual&&['logged','활동 상태 기록 인원','명'],!individual&&['active','참여 인원','명'],
    !individual&&['participation','기록 인원 중 참여율','%'],!individual&&['proactive','적극 활동자','명'],
    !individual&&['repeat','2일 이상 참여','명'],!individual&&['repeatRate','참여자 중 2일 이상','%'],
    ['logDays','상태 기록일','일'],['activeDays',individual?'참여일':'참여 연인원',individual?'일':'명'],
    ['proactiveDays','적극 활동',individual?'일':'명·일'],['supportDays','전도비 후원',individual?'일':'명·일'],
    ['partialDays','소극 활동',individual?'일':'명·일']]);
  add(isClass?'활동시간 분포':'활동시간',[
    ['workMinutes','순활동 시간','분'],['timeDays',individual?'시간 기록일':'시간 기록 연인원',individual?'일':'명'],
    ['activities','활동 구간'],group&&['timedPeople','시간 기록 인원','명'],isClass&&['concentration','최다 참여자 시간 비중','%']]);
  add(isClass?'사후보고와 주관 분담':'사후보고',[
    ['reports','사후보고'],!individual&&['reporters','보고 인원','명'],isClass&&['leaders','주관 인원','명'],
    ['led','주관 보고'],['joined','참여 보고'],['reportedFindings','보고서상 개인 찾기']]);
  add('단계별 도달',stages.map(({key,label})=>[key,label]));
  return sets;
}
export function format(v,unit='건') {
  if(v==null) return '—';
  if(unit==='분'&&v>=60) return Math.floor(v/60).toLocaleString('ko-KR')+'시간'+(v%60?' '+v%60+'분':'');
  return v.toLocaleString('ko-KR')+unit;
}
export function difference(now,prior,unit) {
  if(now==null||prior==null)return {text:'비교 자료 부족'};
  const delta=Math.round((now-prior)*10)/10;
  return {delta,text:delta?(delta>0?'+':'−')+format(Math.abs(delta),unit==='%'?'%p':unit):'유지'};
}

// Keep each dimension independent. A stage count is not a conversion rate from another cohort.
export function insights(series, index, program, individual, findingActions=[]) {
  const profile=profiles[program], now=series[0], prev=series[index], personal=program==='memberData', cls=program==='classData';
  const good=[], check=[], actions=[...findingActions];
  if(!now || !prev) return {good:[], check:[(!now?'기준 7일':offsets[index])+'에 확인할 기록이 없습니다. 미기록 기간은 성장 판단에서 제외합니다.'],
    actions:[...findingActions,'기록이 있는 비교 기간을 선택하고, 해당 기간의 일보와 사후보고 입력 여부를 확인해 보세요.']};
  const compare=(key,label,unit,action)=>{
    const n=value(now,key), p=value(prev,key);
    if(n==null||p==null||n===p)return;
    const text=label+' '+format(p,unit)+' → '+format(n,unit);
    if(n>p)good.push(text);
    else{check.push(text);if(action)actions.push(action);}
  };
  if(personal){
    if(individual&&now.timeDays&&prev.timeDays&&now.timeDays!==prev.timeDays){
      const minutes=Math.round(now.workMinutes/now.timeDays);
      if(now.timeDays>prev.timeDays && now.workMinutes>=prev.workMinutes)
        good.push('활동시간을 기록한 날이 '+prev.timeDays+'일에서 '+now.timeDays+'일로 늘었고 하루 평균 '+format(minutes,'분')+' 활동했습니다.');
      else if(now.timeDays<prev.timeDays&&now.workMinutes>=prev.workMinutes){
        check.push('활동시간은 유지되거나 늘었지만 기록한 날은 '+prev.timeDays+'일에서 '+now.timeDays+'일로 줄었습니다.');
        actions.push('이번 주 하루 평균 '+format(minutes,'분')+'을 두 번에 나누어 참여할 수 있는지 살펴보세요.');
      }
    }
    compare('activeDays',individual?'참여일':'참여 연인원',individual?'일':'명',profile.attempt);
    compare('proactiveDays','적극 활동',individual?'일':'명·일',profile.attempt);
  }else if(cls){
    if(now.logs&&prev.logs&&now.active>prev.active&&now.repeat<=prev.repeat){
      check.push('참여자는 '+(now.active-prev.active)+'명 늘었지만 이틀 이상 참여한 반원은 늘지 않았습니다.');
      actions.push('이번 기간에 하루만 참여한 '+(now.active-now.repeat)+'명에게 다음 소그룹 활동 일정을 제안해 보세요.');
    }
    if(now.leaders>prev.leaders&&now.repeat>prev.repeat)
      good.push('주관 역할을 맡은 반원과 반복 참여 인원이 함께 늘었습니다.');
    compare('repeat','2일 이상 참여한 반원','명',profile.attempt);
    compare('leaders','주관을 맡은 반원','명','경험이 있는 주관자와 새로운 주관자가 함께 준비할 활동을 한 번 정해 보세요.');
    if(now.timedPeople>1 && value(now,'concentration')>50){
      check.push('한 명이 반 전체 활동시간의 '+format(value(now,'concentration'),'%')+'를 차지했습니다.');
      actions.push('최다 참여자와 다른 반원이 함께할 수 있는 짧은 활동을 잡아 시간 부담을 나눠 보세요.');
    }
  }else{
    if(now.logs&&prev.logs&&now.workMinutes&&prev.workMinutes){
      if(now.active<prev.active&&now.workMinutes>=prev.workMinutes){
        check.push('구역 활동시간은 유지되거나 늘었지만 참여자는 '+prev.active+'명에서 '+now.active+'명으로 줄었습니다.');
        actions.push('전체 시간을 늘리기 전에 각 반에서 한 명씩 더 참여할 수 있는 시간대를 찾아보세요.');
      }else if(now.active>prev.active&&now.reporters>prev.reporters)
        good.push('참여자와 사후보고 인원이 함께 늘어 더 많은 구성원이 활동과 보고에 참여했습니다.');
    }
    compare('participation','기록 인원 중 참여율','%',profile.attempt);
    compare('proactive','적극 활동자','명',profile.attempt);
    compare('reporters','사후보고에 참여한 인원','명','구역별 주관자에게 참여자 사후보고 누락 여부를 확인해 보세요.');
  }
  if(!now.logs||!prev.logs)check.push('활동 상태가 빠진 기간이 있어 참여 변화를 판단하기 어렵습니다.');
  else if(now.logDays!==prev.logDays)check.push('활동 상태를 기록한 날이 '+prev.logDays+'일과 '+now.logDays+'일로 다릅니다. 참여 변화와 함께 확인하세요.');
  compare('workMinutes','순활동 시간','분',personal?'지난번에 활동한 요일 중 가능한 날을 골라 활동 시간을 다시 확보해 보세요.':profile.attempt);
  compare('reports','사후보고','건','활동 종료 직후 주관·참여 보고를 함께 마치는 시간을 정해 보세요.');
  if(now.unknownTimes)check.push('시간 또는 명부를 확인할 수 없는 활동 '+now.unknownTimes+'건은 시간 합계에서 제외했습니다.');
  if(now.workMinutes&&prev.workMinutes&&now.workMinutes>prev.workMinutes&&value(now,'reports')<value(prev,'reports'))
    check.push('활동시간이 늘어난 기간에 사후보고는 줄었습니다. 수기 활동과 사후보고 대상 활동을 구분해 확인하세요.');
  if(now.reportsWithFindings&&prev.reportsWithFindings)
    compare('reportedFindings','사후보고상 개인 찾기','건','사후보고에서 찾기가 있었던 날의 장소와 활동시간을 다시 확인해 보세요.');
  for(const [key,label] of [['findings','찾B'],['manpik','만픽'],['findA','찾A'],['habB','합B'],['habA','합A'],['youngTta','영따'],['bokshin','복음방'],['cardReceived','신카접수'],['centerRegistered','센터등록']]){
    compare(key,label,'건',key==='findings'?null:label+' 단계로 이어질 대상자의 다음 일정을 점검해 보세요.');
  }
  if(now.workMinutes>prev.workMinutes && value(now,'findings')<value(prev,'findings')){
    check.unshift('활동시간은 늘었지만 찾B는 '+(value(prev,'findings')-value(now,'findings'))+'건 줄었습니다.');
    if(!findingActions.length)actions.unshift('시간을 더 늘리기 전에 활동 장소와 시간대별 찾기를 비교해 보세요.');
  }
  if(!actions.length) actions.push(profile.attempt);
  return {good,check,actions:[...new Set(actions)].slice(0,3)};
}
