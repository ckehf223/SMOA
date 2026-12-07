import {clear,errorMessage,field,h,notice,select} from '../js/ui.js';
import {qualificationBadge,qualificationCheckBadge,qualificationAdviceBadge} from './qualification-badge.js';
const statuses={PENDING:'미배정 검토',ASSIGNED:'배정 완료',CANCELLED:'신청 취소 · 원본 보관',UNASSESSED:'판별 전',LEGACY_ASSIGNED:'기존 배정 자료',LEGACY_CANCELLED:'기존 취소 · 원본 보관'};
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export async function mountQualificationReview(ctx,container,application,onChanged) {
  const base='/api/programs/'+ctx.programId,endpoint=base+'/items/'+encodeURIComponent(application.applicationId);
  const root=h('section',{class:'qualification-review ya-detail-group'});container.append(root);
  let current,busy=false;
  const assignmentDraft={date:today(),district:'',employee:'',reason:'',touched:false,recommendationAttempted:false};
  const feedback=h('div',{role:'status'});
  async function run(action){if(busy)return;busy=true;try{clear(feedback);current=await action();render();await onChanged?.();}catch(e){clear(feedback).append(notice('error',errorMessage(e)));}finally{busy=false;}}
  function render(){
    const writable=ctx.programId==='applicationReview'&&ctx.permissions?.write&&current.writable;
    const pending=['PENDING','UNASSESSED'].includes(current.status);
    const assessment=current.currentAssessment||current.automatic;
    const preview=!!current.currentAssessment&&JSON.stringify(current.currentAssessment)!==JSON.stringify(current.automatic);
    const checks=(assessment?.checks||[]).filter(c=>['AGE','TRAVEL','TRAVEL_SOURCE','CONFIG','DISABLED'].includes(c.code));
    const fieldAdvice=(assessment?.checks||[]).find(c=>c.code==='FIELD');
    const heading=h('header',{class:'qualification-heading'},h('div',{class:'qualification-title'},h('h4',{text:current.currentAssessment?'합자 판별':'저장된 합자 판별'}),qualificationBadge(assessment?.decision)),
      h('span',{class:'muted',text:statuses[current.status]||current.status}),
      current.finalDecision?h('div',{class:'qualification-final'},h('span',{text:'최종 판정'}),qualificationBadge(current.finalDecision)):null);
    const details=h('ul',{class:'qualification-checks'},checks.map(c=>h('li',{'data-verdict':c.verdict},
      h('div',{class:'qualification-check-head'},h('strong',{text:({AGE:'나이',TRAVEL:'거주지',TRAVEL_SOURCE:'거주지'}[c.code]||c.label)}),qualificationCheckBadge(c.verdict)),
      c.code==='AGE'&&assessment?.koreanAge!=null?h('p',{class:'qualification-age',text:'한국나이 '+assessment.koreanAge+'세'}):null,
      h('details',{},h('summary',{text:'판별 근거 보기'}),h('p',{text:c.detail})))));
    const advice=fieldAdvice?h('section',{class:'qualification-field-advice','aria-label':'학과·직종 참고 의견'},
      h('div',{class:'qualification-advice-heading'},h('strong',{text:'학과·직종 참고 의견'}),qualificationAdviceBadge(fieldAdvice.verdict)),
      h('p',{class:'muted',text:'시간 확보 가능성에 대한 참고 의견이며, 최종 합자 판정에는 반영하지 않습니다.'}),
      h('details',{},h('summary',{text:'분야 분석 의견 보기'}),h('p',{text:fieldAdvice.detail}))):null;
    clear(root).append(heading,assessment?h('p',{class:'qualification-reference muted',text:'신청일 '+assessment.referenceDate+' 기준 · '+(current.currentAssessment?'최종 판별: 나이·거주지 두 항목':'저장 당시 결과 · 현재 최종 기준은 나이·거주지 두 항목')}):
      notice('info','자동 판별 기록이 없는 기존 신청입니다. 원본을 확인한 뒤 판별할 수 있습니다.'),details,...(advice?[advice]:[]),feedback);
    if(preview)details.before(h('div',{class:'qualification-preview'},h('strong',{text:'현재 기준 미리보기'}),
      h('span',{text:'저장된 판별'}),qualificationBadge(current.automatic?.decision),h('span',{text:'다시 판별하면 결과를 저장합니다. 배정은 별도로 처리합니다.'})));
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
      why=h('input',{required:true,maxlength:1000,placeholder:'확인한 내용과 근거'});
    const travel=select([['','거주지와 등록 지역 기준 자동 연결'],['__unknown__','이동시간 확인 필요'],...(current.travelProfiles||[]).map(t=>[t.id,t.label])],f.travelProfileId||'');
    const travelInfo=h('div',{class:'muted'});
    function showTravel(){
      const t=current.travelProfiles.find(t=>t.id===travel.value);clear(travelInfo);
      if(!t){travelInfo.append('동·역·대학 표현을 가까운 등록 역 또는 대표역에 연결합니다. 출발 역 → 강동역 시간만 사용하며 집→역 도보·버스 접근시간은 제외합니다. 위치가 불명확하면 검토로 남깁니다.');return;}
      if(t.basis?.type==='MAP_APPROVED'){
        travelInfo.append(h('p',{text:'사용자 제공 강조 지도·생활권 · 이동 조건 통과'}),h('p',{text:t.basis.path+' · '+t.basis.notes}));return;
      }
      travelInfo.append(h('a',{href:t.sourceUrl,target:'_blank',rel:'noopener noreferrer',text:t.basis?'공개 기준 원본 보기':'지도 근거 보기'}),
        ' · '+(t.basis?'기준 작성일 ':'지도 확인일 ')+t.checkedAt,
        t.basis?h('p',{text:'대략 예상 · 경로 '+t.basis.path+' · '+t.basis.notes}):null,
        h('p',{text:'출발 역 → 강동역: '+(t.samples.length?Math.max(...t.samples.map(x=>x.minutes))+'분':'미확인')+' · 집→역 접근시간 제외'}));
    }
    travel.addEventListener('change',showTravel);showTravel();
    return h('details',{class:'qualification-evidence'},h('summary',{text:'응답·근거 확인 후 다시 판별'}),
      h('form',{onsubmit:e=>{e.preventDefault();
        void run(()=>ctx.api.put(endpoint+'/evaluate',{revision:current.revision,reason:why.value,facts:{birthAnswer:birth.value,occupation:occupation.value,field:job.value,
          residence:residence.value,availability:f.availability||'',slots:{},travelProfileId:travel.value||null}}));}},
      h('p',{class:'muted',text:'신청 원본은 보존합니다. 이 화면에서 확인한 값은 판별 근거로 따로 저장됩니다.'}),
      h('div',{class:'qualification-grid'},field('생년월일·한국나이 응답',birth),field('직종',occupation),field('전공·직업 분야',job),field('거주지',residence)),
      h('p',{class:'muted',text:'최종 합자는 나이·거주지만으로 판별합니다. 학과·직종 분석은 시간 확보 가능성에 대한 참고 의견으로 보관하며, 결과에는 반영하지 않습니다.'}),
      field('이동시간 기준 자료',travel),travelInfo,
      field('확인·수정 사유',why),h('button',{type:'submit',class:'btn primary',text:'근거 저장·다시 판별'})));
  }
  function assignmentForm(){
    const date=h('input',{type:'date',value:assignmentDraft.date,max:today(),required:true}),district=select([['','구역 선택']],'',{required:true}),employee=select([['','인도자 선택']],'',{required:true}),
      why=h('textarea',{required:true,maxlength:1000,rows:2,placeholder:'배정 또는 취소 사유'},assignmentDraft.reason),message=h('p',{class:'muted',role:'status'}),
      section=h('section',{class:'qualification-assignment'}),assign=h('button',{type:'submit',class:'btn primary',text:'확인 후 배정',disabled:true});
    let seq=0,validOptions=false;
    const remember=()=>Object.assign(assignmentDraft,{date:date.value,district:district.value,employee:employee.value,reason:why.value});
    async function options(){
      const request=++seq,chosenDistrict=district.value||assignmentDraft.district,chosenEmployee=employee.value||assignmentDraft.employee;
      validOptions=false;assign.disabled=true;employee.disabled=true;
      if(!date.value){message.textContent='일보 등록일을 선택해 주세요.';employee.replaceChildren(h('option',{value:'',text:'인도자 선택'}));return;}
      const query=new URLSearchParams({date:date.value,applicationId:application.applicationId});
      if(chosenDistrict){const[r,d]=JSON.parse(chosenDistrict);query.set('regionCode',r);query.set('districtCode',d);}
      message.textContent='추천인과 선택한 일자의 명부를 확인하고 있습니다.';
      try{
        const data=await ctx.api.get(base+'/assignment-options?'+query);
        if(request!==seq||!section.isConnected)return;
        const choices=new Set(data.districts.map(d=>JSON.stringify([d.regionCode,d.districtCode])));
        district.replaceChildren(h('option',{value:'',text:'구역 선택'}),...data.districts.map(d=>h('option',{value:JSON.stringify([d.regionCode,d.districtCode]),text:d.name})));
        district.value=choices.has(chosenDistrict)?chosenDistrict:'';
        const recommended=data.recommended,recommendedDistrict=recommended?JSON.stringify([recommended.regionCode,recommended.districtCode]):'';
        const firstDefault=!assignmentDraft.recommendationAttempted&&!assignmentDraft.touched&&!chosenDistrict&&!chosenEmployee;
        if(firstDefault&&choices.has(recommendedDistrict))district.value=recommendedDistrict;
        const employees=district.value?data.employees:[];
        employee.replaceChildren(h('option',{value:'',text:'인도자 선택'}),...employees.map(p=>h('option',{value:p.id,text:p.name+(p.className?' · '+p.className:'')})));
        const desired=firstDefault&&recommended&&district.value===recommendedDistrict?String(recommended.employeeId):String(chosenEmployee);
        employee.value=employees.some(p=>String(p.id)===desired)?desired:'';
        assignmentDraft.recommendationAttempted=true;remember();
        const applied=recommended&&district.value===recommendedDistrict&&employee.value===String(recommended.employeeId)&&!assignmentDraft.touched;
        message.textContent=applied?'추천인의 구역·인도자를 기본 선택했습니다. 관리자가 변경할 수 있습니다.':
          chosenEmployee&&!employee.value?'선택한 일자의 명부에 기존 인도자가 없어 다시 선택해 주세요.':
          data.recommendationMessage||'배정 권한이 있는 구역과 선택한 일자의 명부를 사용합니다.';
        validOptions=true;assign.disabled=false;employee.disabled=false;
      }catch(e){if(request!==seq||!section.isConnected)return;message.textContent=errorMessage(e);employee.replaceChildren(h('option',{value:'',text:'명부 확인 필요'}));}
    }
    district.addEventListener('change',()=>{assignmentDraft.touched=true;assignmentDraft.employee='';employee.replaceChildren(h('option',{value:'',text:'인도자 선택'}));remember();void options();});
    employee.addEventListener('change',()=>{assignmentDraft.touched=true;remember();});
    date.addEventListener('change',()=>{assignmentDraft.date=date.value;void options();});why.addEventListener('input',remember);
    queueMicrotask(()=>void options());
    const cancel=h('button',{type:'button',class:'btn danger',text:'신청 취소',onclick:()=>{if(!why.reportValidity())return;void run(()=>ctx.api.put(endpoint+'/review',{action:'CANCEL',revision:current.revision,reason:why.value}));}});
    section.append(h('h4',{text:'검토 및 배정'}),
      ...((current.currentAssessment||current.automatic)?.decision!=='O'?[notice('warn','자동 O 판정이 아닙니다. 확인 후 배정하려면 사유를 남겨 주세요.')]:[]),
      h('form',{onsubmit:e=>{e.preventDefault();if(!validOptions){message.textContent='선택한 일자의 명부를 먼저 확인해 주세요.';return;}if(!district.value||!employee.value){message.textContent='구역과 인도자를 선택해 주세요.';return;}const[regionCode,districtCode]=JSON.parse(district.value);
        void run(()=>ctx.api.put(endpoint+'/review',{action:'ASSIGN',revision:current.revision,reason:why.value,date:date.value,regionCode,districtCode,employeeId:employee.value}));}},
      h('div',{class:'qualification-grid'},field('일보 등록일',date),field('배정 구역',district),field('인도자',employee)),message,field('검토 사유',why),
      h('p',{class:'qualification-assignment-note muted',text:'배정 시 대상자·콜링시트·전도일보에 함께 반영합니다. 취소해도 신청 원본과 이력은 보관합니다.'}),
      h('div',{class:'actions'},assign,cancel)));
    return section;
  }
  try{current=await ctx.api.get(endpoint+'/qualification');render();}catch(e){root.append(notice('error',errorMessage(e)));}
}
