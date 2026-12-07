import {clear,errorMessage,field,h,notice} from '../js/ui.js';
const API='/api/programs/settings/data/qualification';
const SLOTS=[['MON_AM','월 오전'],['MON_PM','월 저녁'],['WED_AM','수 오전'],['WED_PM','수 저녁'],['FRI_AM','금 오전'],['FRI_PM','금 저녁']];
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const words=value=>(value||'').split(/[\n,]+/).map(x=>x.trim()).filter(Boolean);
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
      h('label',{},enabled,' 새 신청에 합자 기준 자동 판별 적용 (끄면 관리자 검토 대기)'),
      h('p',{class:'muted',text:'외부 AI 없이 동작합니다. 조건 충족과 인도자가 모두 확인되면 자동 배정하고, 그 외에는 미배정으로 보관합니다. 기존 배정 자료는 바꾸지 않습니다.'}),
      h('h4',{text:'연도별 한국나이'}),ages,
      write?h('button',{type:'button',class:'btn',text:'연도 기준 추가',onclick:()=>{if(ageRows.length>=20)return;ageRows.push({year:h('input',{type:'number',value:Number(ageRows.at(-1)?.year.value||2027)+1,min:2000,max:2200,required:true}),minimum:h('input',{type:'number',min:0,max:120,value:20,required:true}),maximum:h('input',{type:'number',min:0,max:120,value:30,required:true})});ageFields();}}):null,
      h('div',{class:'qualification-grid'},field('강동역까지 최대 대중교통 시간(분)',max),field('직접 확인한 지도 자료 유효기간(일)',valid)),
      h('p',{class:'muted',text:'월·수·금 모두 오전 10:30~13:00 또는 저녁 19:30~21:00에 참여해야 합니다. 요일마다 시간대를 달리해도 됩니다.'}),
      h('div',{class:'qualification-grid'},field('학생 전공 제외 목록',student,'쉼표 또는 줄바꿈으로 구분'),field('직장인 직업 제외 목록',job,'쉼표 또는 줄바꿈으로 구분')),
      h('details',{},h('summary',{text:'허용 목록으로 추가 제한'}),h('p',{class:'muted',text:'비워 두면 제외 목록에 해당하지 않는 분야를 허용합니다. 목록을 입력하면 일치하지 않는 분야는 검토 필요로 남깁니다.'}),
        field('학생 전공 허용 목록',allowStudent),field('직장인 직업 허용 목록',allowJob)),
      write?h('button',{type:'submit',class:'btn primary',text:'합자 판별 기준 저장'}):null,feedback);
    clear(panel).append(h('h3',{text:'신청서 합자 판별 기준'}),form,h('hr'),h('h4',{text:'강동역 이동시간 기준 자료'}),
      h('p',{class:'muted',text:'지도 지정 구간·생활권은 소요분과 관계없이 이동 조건을 통과합니다. 천호동·송파구·다산처럼 입력해도 연결합니다. 그 밖의 지역은 공개자료로 만든 5분 단위의 대략 예상값을 사용합니다. 실시간 조회나 실측 통계가 아니며, 위치가 불명확하면 검토로 남깁니다.'}),
      h('p',{class:'muted'},'자료: 서울교통공사·행정안전부 공개 교통자료 / ',h('a',{href:'https://github.com/minseok852/subway-etl',target:'_blank',rel:'noopener noreferrer',text:'subway-etl 가공자료'}),'. 버스·급행이 더 빠를 수 있어 기준 초과 예상은 검토로 남깁니다.'));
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
          h('p',{text:approved?'월·수·금 오전·저녁 모두 이동 조건 통과 · 참여 가능 여부는 별도 확인':SLOTS.map(([slot,label])=>{const v=profile.samples.filter(s=>s.slot===slot).map(s=>s.minutes);return label+' '+(v.length?Math.max(...v)+'분':'미확인');}).join(' / ')}),
          write&&!basis?h('div',{class:'actions'},h('button',{type:'button',class:'btn',text:'이동시간 수정',onclick:()=>editProfile(profile)}),h('button',{type:'button',class:'btn ghost',text:'이 기준 삭제',onclick:()=>void save({...r,travelProfiles:r.travelProfiles.filter(t=>t.id!==profile.id)},feedback)})):null));
      }
    }
    search.addEventListener('input',renderProfiles);panel.append(field('이동시간 기준 자료 검색',search),count,list);renderProfiles();
    if(!r.travelProfiles.length)panel.append(notice('info','아직 저장된 이동시간 기준이 없습니다.'));
    if(write)panel.append(h('button',{type:'button',class:'btn',text:'직접 확인한 지도 값 추가',onclick:()=>editProfile()}));
  }

  function editProfile(previous){
    const label=h('input',{value:previous?.label||'',required:true,maxlength:120}),aliases=h('textarea',{rows:2,required:true},previous?.aliases.join(', ')||''),
      source=h('input',{type:'url',required:true,value:previous?.sourceUrl||'',placeholder:'https://map.naver.com/… 또는 https://map.kakao.com/…'}),
      checked=h('input',{type:'date',required:true,value:previous?.checkedAt||today(),max:today()});
    const samples=Object.fromEntries(SLOTS.map(([slot])=>[slot,h('input',{value:previous?.samples.filter(x=>x.slot===slot).map(x=>x.minutes).join(', ')||'',placeholder:'예: 30, 32, 35','aria-label':SLOTS.find(x=>x[0]===slot)[1]+' 이동시간 관측분'})]));
    const error=h('div',{role:'status'}),dialog=h('dialog',{class:'panel qualification-profile-dialog'});
    const form=h('form',{onsubmit:async e=>{e.preventDefault();clear(error);const observations=[];for(const[slot,input]of Object.entries(samples))for(const v of words(input.value)){
        if(!/^\d{1,3}$/.test(v)||Number(v)<1||Number(v)>240){error.append(notice('error','이동시간은 1~240 사이의 분으로 입력해 주세요.'));return;}observations.push({slot,minutes:Number(v)});}
      const entry={id:previous?.id||crypto.randomUUID(),label:label.value,aliases:words(aliases.value),sourceUrl:source.value,checkedAt:checked.value,samples:observations};
      const next={...state.rules,travelProfiles:[...state.rules.travelProfiles.filter(p=>p.id!==entry.id),entry]};
      if(busy)return;busy=true;try{state=await ctx.api.put(API,next);dialog.close();render();ctx.toast('지도 이동시간을 저장했습니다.','ok');}catch(e){error.append(notice('error',errorMessage(e)));}finally{busy=false;}}},
      h('h3',{text:'강동역 이동시간 근거'}),field('기준 이름',label),field('해당 거주지·역 이름',aliases,'쉼표로 구분하며, 실제로 같은 출발 범위에 해당하는 표현만 등록하세요.'),
      field('네이버·카카오 지도 근거 URL',source),field('지도에서 확인한 날짜',checked),h('div',{class:'qualification-grid'},SLOTS.map(([slot,name])=>field(name+' 관측 소요분',samples[slot]))),
      h('p',{class:'muted',text:'오전 수업 시작 10:30, 저녁 시작 19:30까지 도착하는 대중교통 경로를 확인하세요. 도보·환승 시간을 포함한 값을 사용합니다.'}),error,
      h('div',{class:'actions'},h('button',{type:'submit',class:'btn primary',text:'이동시간 저장'}),h('button',{type:'button',class:'btn ghost',text:'닫기',onclick:()=>dialog.close()})));
    dialog.append(form);dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
  }
  if(!document.querySelector('link[href="/assets/css/qualification-settings.css"]'))document.head.append(h('link',{rel:'stylesheet',href:'/assets/css/qualification-settings.css'}));
  await load();
}
