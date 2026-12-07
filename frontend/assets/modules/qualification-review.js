import {clear,errorMessage,field,h,notice,select} from '../js/ui.js';
const SLOTS=[['MON_AM','월 오전'],['MON_PM','월 저녁'],['WED_AM','수 오전'],['WED_PM','수 저녁'],['FRI_AM','금 오전'],['FRI_PM','금 저녁']];
const decisions={O:'합자 O',X:'비합 X',REVIEW:'검토 필요'};
const statuses={PENDING:'미배정 검토',ASSIGNED:'배정 완료',CANCELLED:'신청 취소 · 원본 보관',UNASSESSED:'판별 전',LEGACY_ASSIGNED:'기존 배정 자료',LEGACY_CANCELLED:'기존 취소 · 원본 보관'};
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export async function mountQualificationReview(ctx,container,application,onChanged) {
  const base='/api/programs/'+ctx.programId,endpoint=base+'/items/'+encodeURIComponent(application.applicationId);
  const root=h('section',{class:'qualification-review ya-detail-group'});container.append(root);
  let current,busy=false;
  const feedback=h('div',{role:'status'});
  async function run(action){if(busy)return;busy=true;try{clear(feedback);current=await action();render();await onChanged?.();}catch(e){clear(feedback).append(notice('error',errorMessage(e)));}finally{busy=false;}}
  function render(){
    const writable=ctx.programId==='applicationReview'&&ctx.permissions?.write&&current.writable;
    const pending=['PENDING','UNASSESSED'].includes(current.status);
    const checks=current.automatic?.checks||[];
    const heading=h('header',{},h('h4',{text:'합자 판별 · '+(decisions[current.automatic?.decision]||'판별 전')}),
      h('p',{class:'muted',text:statuses[current.status]||current.status}),
      current.finalDecision?h('p',{text:'최종 판정: '+(decisions[current.finalDecision]||current.finalDecision)}):null);
    const details=h('ul',{class:'qualification-checks'},checks.map(c=>h('li',{'data-verdict':c.verdict},
      h('strong',{text:c.label+' · '+({PASS:'충족',FAIL:'미충족',UNKNOWN:'확인 필요'}[c.verdict]||c.verdict)}),h('p',{text:c.detail}))));
    clear(root).append(heading,current.automatic?h('p',{class:'muted',text:'신청일 '+current.automatic.referenceDate+' 기준 · 한국나이 · 요일마다 오전/저녁 선택 가능'}):
      notice('info','자동 판별 기록이 없는 기존 신청입니다. 원본을 확인한 뒤 판별할 수 있습니다.'),details,feedback);
    if(writable&&pending)root.append(evidenceForm(),assignmentForm());
    if(writable&&current.status==='CANCELLED'){
      const why=h('input',{required:true,maxlength:1000,placeholder:'복원 사유'});
      root.append(h('form',{onsubmit:e=>{e.preventDefault();void run(()=>ctx.api.put(endpoint+'/review',{action:'RESTORE',revision:current.revision,reason:why.value}));}},
        field('다시 검토할 사유',why),h('button',{type:'submit',class:'btn',text:'검토 상태로 복원'})));
    }
    if(current.history?.length)root.append(h('details',{},h('summary',{text:'판별·검토 이력 '+current.history.length+'건'}),
      h('ul',{},[...current.history].reverse().map(e=>h('li',{},new Date(e.at).toLocaleString('ko-KR')+' · '+
        ({AUTO_ASSIGN:'자동 배정',AUTO_EVALUATE:'접수 시 판별',EVALUATE:'다시 판별',ASSIGN:'관리자 배정',CANCEL:'신청 취소',RESTORE:'검토 복원'}[e.action]||e.action)+' · '+e.reason)))));
  }
  function evidenceForm(){
    const f=current.evidence||{},birth=h('input',{value:f.birthAnswer||'',maxlength:64}),occupation=select(['학생','직장인','기타'],f.occupation||'기타'),
      job=h('input',{value:f.field||'',maxlength:200}),residence=h('input',{value:f.residence||'',maxlength:120}),
      availability=h('textarea',{rows:2,maxlength:1000},f.availability||''),why=h('input',{required:true,maxlength:1000,placeholder:'확인한 내용과 근거'});
    const slots=Object.fromEntries(SLOTS.map(([key,label])=>[key,select([['','원문 기준'],['Y','가능'],['N','불가'],['?','확인 필요']],
      f.slots?.[key]===true?'Y':f.slots?.[key]===false?'N':f.slots&&key in f.slots?'?':'',{'aria-label':label+' 참여 가능 여부'})]));
    const travel=select([['','거주지와 등록 지역 기준 자동 연결'],['__unknown__','이동시간 확인 필요'],...(current.travelProfiles||[]).map(t=>[t.id,t.label])],f.travelProfileId||'');
    const travelInfo=h('div',{class:'muted'});
    function showTravel(){
      const t=current.travelProfiles.find(t=>t.id===travel.value);clear(travelInfo);
      if(!t){travelInfo.append('거주지의 지도 지정 생활권을 우선 적용하고, 그 밖은 대략 예상값을 연결합니다. 위치가 불명확하면 검토로 남깁니다.');return;}
      if(t.basis?.type==='MAP_APPROVED'){
        travelInfo.append(h('p',{text:'사용자 제공 강조 지도·생활권 · 이동 조건 통과'}),h('p',{text:t.basis.path+' · '+t.basis.notes}));return;
      }
      travelInfo.append(h('a',{href:t.sourceUrl,target:'_blank',rel:'noopener noreferrer',text:t.basis?'공개 기준 원본 보기':'지도 근거 보기'}),
        ' · '+(t.basis?'기준 작성일 ':'지도 확인일 ')+t.checkedAt,
        t.basis?h('p',{text:'대략 예상 · 경로 '+t.basis.path+' · '+t.basis.notes}):null,
        h('p',{text:SLOTS.map(([key,label])=>{const values=t.samples.filter(x=>x.slot===key).map(x=>x.minutes);return label+' '+(values.length?Math.max(...values)+'분':'미확인');}).join(' / ')}));
    }
    travel.addEventListener('change',showTravel);showTravel();
    return h('details',{class:'qualification-evidence'},h('summary',{text:'응답·근거 확인 후 다시 판별'}),
      h('form',{onsubmit:e=>{e.preventDefault();const confirmed={};for(const[key,input]of Object.entries(slots))if(input.value)confirmed[key]=input.value==='?'?null:input.value==='Y';
        void run(()=>ctx.api.put(endpoint+'/evaluate',{revision:current.revision,reason:why.value,facts:{birthAnswer:birth.value,occupation:occupation.value,field:job.value,
          residence:residence.value,availability:availability.value,slots:confirmed,travelProfileId:travel.value||null}}));}},
      h('p',{class:'muted',text:'신청 원본은 보존합니다. 이 화면에서 확인한 값은 판별 근거로 따로 저장됩니다.'}),
      h('div',{class:'qualification-grid'},field('생년월일·한국나이 응답',birth),field('직종',occupation),field('전공·직업 분야',job),field('거주지',residence)),
      field('가능 일정 원문·확인 내용',availability),h('p',{class:'muted',text:'오전은 10:30~13:00, 저녁은 19:30~21:00 전체 시간 참여 기준입니다.'}),
      h('div',{class:'qualification-grid'},SLOTS.map(([key,label])=>field(label,slots[key]))),field('이동시간 기준 자료',travel),travelInfo,
      field('확인·수정 사유',why),h('button',{type:'submit',class:'btn primary',text:'근거 저장·다시 판별'})));
  }
  function assignmentForm(){
    const date=h('input',{type:'date',value:today(),max:today(),required:true}),district=select([['','구역 선택']],''),employee=select([['','인도자 선택']],''),
      why=h('textarea',{required:true,maxlength:1000,rows:2,placeholder:'배정 또는 취소 사유'}),message=h('p',{class:'muted'});
    let seq=0;
    async function options(){const request=++seq;employee.replaceChildren(h('option',{value:'',text:'인도자 선택'}));const query=new URLSearchParams();
      if(district.value){const[r,d]=JSON.parse(district.value);query.set('regionCode',r);query.set('districtCode',d);}query.set('date',date.value);
      try{const data=await ctx.api.get(base+'/assignment-options?'+query);if(request!==seq||!root.isConnected)return;
        if(district.options.length===1)for(const d of data.districts)district.append(h('option',{value:JSON.stringify([d.regionCode,d.districtCode]),text:d.name}));
        for(const p of data.employees)employee.append(h('option',{value:p.id,text:p.name+(p.className?' · '+p.className:'')}));message.textContent='배정 권한이 있는 구역과 선택한 일자의 명부를 사용합니다.';
      }catch(e){message.textContent=errorMessage(e);}}
    district.addEventListener('change',()=>void options());date.addEventListener('change',()=>void options());queueMicrotask(()=>void options());
    const cancel=h('button',{type:'button',class:'btn danger',text:'신청 취소',onclick:()=>{if(!why.reportValidity())return;void run(()=>ctx.api.put(endpoint+'/review',{action:'CANCEL',revision:current.revision,reason:why.value}));}});
    return h('section',{class:'qualification-assignment'},h('h4',{text:'관리자 배정·취소'}),
      current.automatic?.decision!=='O'?notice('warn','자동 O 판정이 아닙니다. 확인 후 배정하려면 사유를 남겨 주세요.'):null,
      h('form',{onsubmit:e=>{e.preventDefault();if(!district.value||!employee.value){message.textContent='구역과 인도자를 선택해 주세요.';return;}const[regionCode,districtCode]=JSON.parse(district.value);
        void run(()=>ctx.api.put(endpoint+'/review',{action:'ASSIGN',revision:current.revision,reason:why.value,date:date.value,regionCode,districtCode,employeeId:employee.value}));}},
      h('div',{class:'qualification-grid'},field('일보 등록일',date),field('배정 구역',district),field('인도자',employee)),message,field('검토 사유',why),
      h('p',{class:'muted',text:'배정하면 대상자·콜링시트·전도일보에 함께 반영합니다. 취소하면 업무 목록에서 제외하고 신청 원본과 검토 이력을 보관합니다.'}),
      h('div',{class:'actions'},h('button',{type:'submit',class:'btn primary',text:'확인 후 배정'}),cancel)));
  }
  try{current=await ctx.api.get(endpoint+'/qualification');render();}catch(e){root.append(notice('error',errorMessage(e)));}
}
