import {clear,errorMessage,field,h,notice,select} from '../js/ui.js';
const API='/api/programs/settings/data/qualification';
const SLOTS=[['MON_AM','월 오전'],['MON_PM','월 저녁'],['WED_AM','수 오전'],['WED_PM','수 저녁'],['FRI_AM','금 오전'],['FRI_PM','금 저녁']];
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const words=value=>(value||'').split(/[\n,]+/).map(x=>x.trim()).filter(Boolean);
const TENDENCIES=[['MORNING','참고 · 오전 확보 가능성'],['EVENING','참고 · 저녁 확보 가능성'],['FLEXIBLE','참고 · 시간 조정 가능성'],['DIFFICULT','참고 · 확보 어려움 가능성'],['REVIEW','참고 · 판단 유보'],['EXCLUDE','참고 · 제외 분야']];
export async function mountQualificationSettings(ctx,host){
  const panel=h('section',{class:'panel qualification-settings'});host.append(panel);let state,busy=false;
  async function load(){try{state=await ctx.api.get(API);render();}catch(e){clear(panel).append(notice('error',errorMessage(e)));}}
  async function save(rules,feedback){if(busy)return;busy=true;try{state=await ctx.api.put(API,rules);render();ctx.toast('신청서 판별 기준을 저장했습니다.','ok');}catch(e){clear(feedback).append(notice('error',errorMessage(e)));}finally{busy=false;}}
  function render(){
    const r=state.rules,write=state.writable&&ctx.permissions?.write;
    const enabled=h('input',{type:'checkbox',checked:r.enabled,disabled:!write});
    const ageRows=r.ages.map(a=>({year:h('input',{type:'number',value:a.year,min:2000,max:2200,required:true,disabled:!write}),
      minimum:h('input',{type:'number',value:a.minimum,min:0,max:120,required:true,disabled:!write}),
      maximum:h('input',{type:'number',value:a.maximum,min:0,max:120,required:true,disabled:!write})}));
    const ages=h('div',{class:'qualification-age-settings'});
    function ageFields(){clear(ages).append(...ageRows.map(a=>h('div',{class:'qualification-grid'},field('적용 연도',a.year),field('한국나이 최소',a.minimum),field('한국나이 최대',a.maximum))));}
    const max=h('input',{type:'number',min:1,max:180,value:r.maxTravelMinutes,required:true,disabled:!write}),
      valid=h('input',{type:'number',min:1,max:365,value:r.travelValidityDays,required:true,disabled:!write});
    const student=h('textarea',{rows:4,disabled:!write},r.blockedStudentFields.join(', ')),job=h('textarea',{rows:4,disabled:!write},r.blockedJobs.join(', '));
    const allowStudent=h('textarea',{rows:2,disabled:!write},r.allowedStudentFields.join(', ')),allowJob=h('textarea',{rows:2,disabled:!write},r.allowedJobs.join(', '));
    const feedback=h('div',{role:'status'});
    const form=h('form',{onsubmit:e=>{e.preventDefault();void save({...r,enabled:enabled.checked,ages:ageRows.map(a=>({year:Number(a.year.value),minimum:Number(a.minimum.value),maximum:Number(a.maximum.value)})),
      maxTravelMinutes:Number(max.value),travelValidityDays:Number(valid.value),blockedStudentFields:words(student.value),blockedJobs:words(job.value),
      allowedStudentFields:words(allowStudent.value),allowedJobs:words(allowJob.value)},feedback);}},
      h('label',{},enabled,' 새 신청에 합자 참고 판별 사용 (배정 여부에는 영향 없음)'),
      h('p',{class:'muted',text:'합자 판별은 확인용입니다. 추천인이 배정 가능한 명부 한 명과 일치하면 판별 결과와 관계없이 자동 배정합니다. 추천인이 확인되지 않거나 여러 명과 일치하면 검토 대상으로 보관합니다. 판별을 꺼도 추천인에 따른 배정은 계속됩니다.'}),
      h('h4',{text:'연도별 한국나이'}),ages,
      write?h('button',{type:'button',class:'btn',text:'연도 기준 추가',onclick:()=>{if(ageRows.length>=20)return;ageRows.push({year:h('input',{type:'number',value:Number(ageRows.at(-1)?.year.value||2027)+1,min:2000,max:2200,required:true}),minimum:h('input',{type:'number',min:0,max:120,value:20,required:true}),maximum:h('input',{type:'number',min:0,max:120,value:30,required:true})});ageFields();}}):null,
      h('div',{class:'qualification-grid'},field('출발 역 → 강동역 최대 시간(분)',max),field('직접 확인한 지도 자료 유효기간(일)',valid)),
      notice('info','합자 참고 결과는 한국나이·거주지 두 항목으로 판별하며 자동 배정 조건에는 반영하지 않습니다. 학과·직종 분석과 아래 분야별 기준은 시간 확보 가능성에 대한 참고 의견입니다.'),
      h('div',{class:'qualification-grid'},field('학생 전공 참고 제외 표현',student,'쉼표 또는 줄바꿈으로 구분'),field('직장·기타 참고 제외 표현',job,'쉼표 또는 줄바꿈으로 구분')),
      h('details',{},h('summary',{text:'분야 참고 허용 목록'}),h('p',{class:'muted',text:'목록을 입력하면 일치하지 않는 분야를 참고 의견에서 판단 유보로 표시합니다. 나이·거주지에 따른 최종 합자 결과에는 영향을 주지 않습니다.'}),
        field('학생 전공 참고 허용 목록',allowStudent),field('직장·기타 참고 허용 목록',allowJob)),
      write?h('button',{type:'submit',class:'btn primary',text:'합자 판별 기준 저장'}):null,feedback);
    clear(panel).append(h('h3',{text:'신청서 합자 참고 판별 기준'}),form,h('hr'),fieldCatalogue(r,write,feedback),h('hr'),h('h4',{text:'강동역 이동시간 기준 자료'}),
      h('p',{class:'muted',text:'천호·천호동·천호1동·천호역, 대학명 등을 가까운 등록 역/대표역에 연결합니다. 출발 역부터 강동역까지의 대략 시간만 사용하며 집→역 도보·버스 접근시간은 제외합니다. 구 이름만 있으면 대표역임을 표시합니다. 강조 지도 지정 역은 이동 조건을 통과합니다. 위치가 불명확하면 판별 결과에 확인 필요로 표시합니다.'}),
      h('p',{class:'muted'},'자료: 서울교통공사·행정안전부 공개 교통자료 / ',h('a',{href:'https://github.com/minseok852/subway-etl',target:'_blank',rel:'noopener noreferrer',text:'subway-etl 가공자료'}),'. 버스·급행이 더 빠를 수 있어 기준 초과 예상은 판별 결과에 확인 필요로 표시합니다.'));
    ageFields();
    const generated=r.travelProfiles.filter(p=>p.basis?.type==='BASELINE_ESTIMATE').length;
    const approved=r.travelProfiles.filter(p=>p.basis?.type==='MAP_APPROVED').length;
    panel.append(notice('info','저장된 기준 '+r.travelProfiles.length+'개 · 지도 통과 '+approved+'개 · 대략 예상 '+generated+'개 · 직접 확인 자료 '+(r.travelProfiles.length-generated-approved)+'개'));
    const search=h('input',{type:'search',placeholder:'예: 오금동, 군자역, 하남',maxlength:120,'aria-label':'이동시간 기준 자료 검색'}),list=h('div',{class:'qualification-catalogue'}),count=h('p',{class:'muted',role:'status'});
    function renderProfiles(){
      const q=search.value.normalize('NFKC').replace(/\s/g,'').toLowerCase();
      const matches=r.travelProfiles.filter(p=>(p.label+' '+p.aliases.join(' ')).normalize('NFKC').replace(/\s/g,'').toLowerCase().includes(q));
      clear(list);count.textContent=matches.length+'개 중 '+Math.min(matches.length,30)+'개 표시'+(matches.length>30?' · 검색어를 좁혀 주세요.':'');
      for(const profile of matches.slice(0,30)){const basis=profile.basis,approved=basis?.type==='MAP_APPROVED';
        list.append(h('details',{},h('summary',{text:profile.label+' · '+(approved?'이동 조건 통과':basis?'대략 예상':'지도 확인')+' '+profile.checkedAt}),
          h('p',{text:'적용 표현: '+profile.aliases.join(', ')}),approved?h('p',{text:'근거: 2026-12-07 사용자 제공 강조 지도·생활권 기준'}):h('a',{href:profile.sourceUrl,target:'_blank',rel:'noopener noreferrer',text:basis?'공개 원자료 보기':'등록한 지도 근거 열기'}),
          basis?h('p',{text:'자료 버전 '+basis.version+' · 경로 '+basis.path}):null,basis?h('p',{class:'muted',text:basis.notes}):null,
          h('p',{text:approved?'지도 지정 역 · 이동 조건 통과':'출발 역 → 강동역 '+(profile.samples.length?Math.max(...profile.samples.map(s=>s.minutes))+'분':'미확인')+' · 집→역 접근시간 제외'}),
          write&&!basis?h('div',{class:'actions'},h('button',{type:'button',class:'btn',text:'이동시간 수정',onclick:()=>editProfile(profile)}),h('button',{type:'button',class:'btn ghost',text:'이 기준 삭제',onclick:()=>void save({...r,travelProfiles:r.travelProfiles.filter(t=>t.id!==profile.id)},feedback)})):null));
      }
    }
    search.addEventListener('input',renderProfiles);panel.append(field('이동시간 기준 자료 검색',search),count,list);renderProfiles();
    if(!r.travelProfiles.length)panel.append(notice('info','아직 저장된 이동시간 기준이 없습니다.'));
    if(write)panel.append(h('button',{type:'button',class:'btn',text:'직접 확인한 지도 값 추가',onclick:()=>editProfile()}));
  }

  function fieldCatalogue(r,write,feedback){
    const section=h('section',{},h('h4',{text:'학과·직종별 참고 의견 기준'}),
      h('p',{class:'muted',text:'최종 합자 판정에 반영하지 않는 시간 확보 가능성 참고 자료입니다. 개인의 실제 시간표를 확인한 결과가 아닙니다. 참고 제외 표현은 이 표보다 우선 적용하며, 같은 우선순위에서는 더 구체적인 표현을 적용합니다.'}));
    const search=h('input',{type:'search',maxlength:120,placeholder:'예: 개발자, 경영학, 대학원, 학원강사','aria-label':'학과·직종 기준 검색'}),
      list=h('div',{class:'qualification-catalogue'}),count=h('p',{class:'muted',role:'status'});
    function renderFields(){
      const q=search.value.normalize('NFKC').replace(/\s/g,'').toLowerCase();
      const matches=(r.fieldProfiles||[]).filter(p=>(p.label+' '+p.aliases.join(' ')).normalize('NFKC').replace(/\s/g,'').toLowerCase().includes(q));
      clear(list);count.textContent=matches.length+'개 중 '+Math.min(matches.length,30)+'개 표시'+(matches.length>30?' · 검색어를 좁혀 주세요.':'');
      for(const p of matches.slice(0,30)){
        const tendency=select(TENDENCIES,p.tendency,{disabled:!write,'aria-label':p.label+' 참고 의견 방식'});
        const kind=select([['ANY','공통'],['STUDENT','학생'],['WORKER','직장·기타']],p.kind,{disabled:!write}),
          priority=h('input',{type:'number',value:p.priority,min:0,max:1000,required:true,disabled:!write});
        const reason=h('textarea',{rows:3,required:true,maxlength:1000,disabled:!write},p.reason),
          aliases=h('textarea',{rows:2,required:true,maxlength:3000,disabled:!write},p.aliases.join(', '));
        list.append(h('details',{},h('summary',{text:p.label+' · '+(TENDENCIES.find(t=>t[0]===p.tendency)?.[1]||p.tendency)}),
          h('p',{class:'muted',text:({ANY:'공통',STUDENT:'학생',WORKER:'직장·기타'}[p.kind]||p.kind)+' · 우선순위 '+p.priority}),
          h('form',{onsubmit:e=>{e.preventDefault();void save({...r,fieldProfiles:r.fieldProfiles.map(v=>v.id===p.id?{...v,kind:kind.value,priority:Number(priority.value),tendency:tendency.value,reason:reason.value,aliases:words(aliases.value)}:v)},feedback);}},
            h('div',{class:'qualification-grid'},field('적용 대상',kind),field('우선순위',priority),field('참고 의견 방식',tendency)),field('적용 표현',aliases),field('추정 이유',reason),
            ...p.sourceUrls.map((url,i)=>h('a',{href:url,target:'_blank',rel:'noopener noreferrer',text:'근거 자료 '+(i+1)})),
            write?h('button',{type:'submit',class:'btn',text:'이 분야 기준 저장'}):null)));
      }
    }
    search.addEventListener('input',renderFields);section.append(field('학과·직종 기준 검색',search),count,list);renderFields();
    if(write)section.append(h('button',{type:'button',class:'btn',text:'학과·직종 기준 추가',onclick:()=>{
      const label=h('input',{required:true,maxlength:120}),aliases=h('textarea',{required:true,rows:2,maxlength:3000}),reason=h('textarea',{required:true,rows:3,maxlength:1000}),
        tendency=select(TENDENCIES,'REVIEW'),kind=select([['ANY','공통'],['STUDENT','학생'],['WORKER','직장·기타']],'ANY'),priority=h('input',{type:'number',min:0,max:1000,value:400,required:true});
      const message=h('div',{role:'status'}),dialog=h('dialog',{class:'panel qualification-profile-dialog'});
      dialog.append(h('form',{onsubmit:async e=>{e.preventDefault();if(busy)return;busy=true;try{
        const profile={id:'custom-'+crypto.randomUUID(),label:label.value,aliases:words(aliases.value),reason:reason.value,tendency:tendency.value,kind:kind.value,priority:Number(priority.value),sourceUrls:[]};
        state=await ctx.api.put(API,{...state.rules,fieldProfiles:[...state.rules.fieldProfiles,profile]});dialog.close();render();ctx.toast('분야 기준을 저장했습니다.','ok');
      }catch(e){clear(message).append(notice('error',errorMessage(e)));}finally{busy=false;}}},h('h3',{text:'학과·직종 기준 추가'}),
        field('기준 이름',label),field('적용 표현',aliases,'쉼표 또는 줄바꿈으로 구분, 각 표현은 두 글자 이상'),
        h('div',{class:'qualification-grid'},field('적용 대상',kind),field('우선순위',priority),field('참고 의견 방식',tendency)),field('추정 이유',reason),
        h('p',{class:'muted',text:'참고 의견에만 사용하며 최종 합자 판정에는 반영하지 않습니다. 숫자가 높은 우선순위를 먼저 적용하고 참고 제외 표현은 분야별 규칙보다 우선합니다.'}),message,
        h('div',{class:'actions'},h('button',{type:'submit',class:'btn primary',text:'분야 기준 저장'}),h('button',{type:'button',class:'btn ghost',text:'닫기',onclick:()=>dialog.close()}))));
      dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
    }}));return section;
  }

  function editProfile(previous){
    const label=h('input',{value:previous?.label||'',required:true,maxlength:120}),aliases=h('textarea',{rows:2,required:true},previous?.aliases.join(', ')||''),
      source=h('input',{type:'url',required:true,value:previous?.sourceUrl||'',placeholder:'https://map.naver.com/… 또는 https://map.kakao.com/…'}),
      checked=h('input',{type:'date',required:true,value:previous?.checkedAt||today(),max:today()});
    const minutes=h('input',{required:true,value:previous?.samples.length?[...new Set(previous.samples.map(x=>x.minutes))].join(', '):'',placeholder:'예: 30, 32, 35','aria-label':'역에서 강동역까지 관측 소요분'});
    const error=h('div',{role:'status'}),dialog=h('dialog',{class:'panel qualification-profile-dialog'});
    const form=h('form',{onsubmit:async e=>{e.preventDefault();clear(error);const observations=[];for(const v of words(minutes.value)){
        if(!/^\d{1,3}$/.test(v)||Number(v)<1||Number(v)>240){error.append(notice('error','이동시간은 1~240 사이의 분으로 입력해 주세요.'));return;}for(const[slot]of SLOTS)observations.push({slot,minutes:Number(v)});}
      const entry={id:previous?.id||crypto.randomUUID(),label:label.value,aliases:words(aliases.value),sourceUrl:source.value,checkedAt:checked.value,samples:observations};
      const next={...state.rules,travelProfiles:[...state.rules.travelProfiles.filter(p=>p.id!==entry.id),entry]};
      if(busy)return;busy=true;try{state=await ctx.api.put(API,next);dialog.close();render();ctx.toast('지도 이동시간을 저장했습니다.','ok');}catch(e){error.append(notice('error',errorMessage(e)));}finally{busy=false;}}},
      h('h3',{text:'강동역 이동시간 근거'}),field('기준 이름',label),field('해당 거주지·역 이름',aliases,'쉼표로 구분하며, 실제로 같은 출발 범위에 해당하는 표현만 등록하세요.'),
      field('네이버·카카오 지도 근거 URL',source),field('지도에서 확인한 날짜',checked),field('출발 역 → 강동역 관측 소요분',minutes),
      h('p',{class:'muted',text:'출발 역에서 강동역까지 열차·환승 기준으로 확인합니다. 집에서 역까지 도보·버스 접근시간은 빼고, 여러 관측값을 쉼표로 입력하면 가장 긴 값을 사용합니다.'}),error,
      h('div',{class:'actions'},h('button',{type:'submit',class:'btn primary',text:'이동시간 저장'}),h('button',{type:'button',class:'btn ghost',text:'닫기',onclick:()=>dialog.close()})));
    dialog.append(form);dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
  }
  if(!document.querySelector('link[href="/assets/css/qualification-settings.css"]'))document.head.append(h('link',{rel:'stylesheet',href:'/assets/css/qualification-settings.css'}));
  await load();
}
