import {clear,errorMessage,field,h,notice,select} from '../js/ui.js';
import {qualificationBadge,qualificationCheckBadge,qualificationAdviceBadge} from './qualification-badge.js';
import {programLinkAttrs} from '../js/app-route.js';
import {targetInformationFields,milestones} from './target-editor.js';
const statuses={PENDING:'검토·배정 대기',HELD:'구역 보류함',RESUBMITTED:'재상신됨',ASSIGNED:'배정 완료',CANCELLED:'신청 취소 · 원본 보관',UNASSESSED:'판별 전',LEGACY_ASSIGNED:'기존 배정 자료',LEGACY_CANCELLED:'기존 취소 · 원본 보관'};
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export async function mountQualificationReview(ctx,container,application,onChanged) {
  const base='/api/programs/'+ctx.programId,endpoint=base+'/items/'+encodeURIComponent(application.applicationId);
  const root=h('section',{class:'qualification-review ya-detail-group'});container.append(root);
  let current,busy=false;
  const assignmentDraft={date:today(),district:application.regionCode&&application.districtCode?JSON.stringify([application.regionCode,application.districtCode]):'',employee:'',reason:'',touched:false,recommendationAttempted:false};
  const feedback=h('div',{role:'status'});
  async function run(action,{refreshDetail=true}={}){if(busy)return;busy=true;try{clear(feedback);current=await action();render();await onChanged?.({refreshDetail});}catch(e){clear(feedback).append(notice('error',errorMessage(e)));}finally{busy=false;}}
  function render(){
    const status=['HELD','RESUBMITTED'].includes(application.qualificationStatus)?application.qualificationStatus:current.status;
    const writable=ctx.programId==='applicationReview'&&ctx.permissions?.write&&current.writable;
    const pending=['PENDING','UNASSESSED'].includes(status);
    const assessment=current.currentAssessment||current.automatic;
    const preview=!!current.currentAssessment&&JSON.stringify(current.currentAssessment)!==JSON.stringify(current.automatic);
    const checks=(assessment?.checks||[]).filter(c=>['AGE','TRAVEL','TRAVEL_SOURCE','CONFIG','DISABLED'].includes(c.code));
    const fieldAdvice=(assessment?.checks||[]).find(c=>c.code==='FIELD');
    const heading=h('header',{class:'qualification-heading'},h('div',{class:'qualification-title'},h('h4',{text:current.currentAssessment?'합자 참고 판별':'저장된 합자 참고 판별'}),qualificationBadge(assessment?.decision)),
      h('span',{class:'muted',text:status==='PENDING'&&application.regionCode&&application.districtCode?'관리자승인 대기중':statuses[status]||status}),
      current.finalDecision?h('div',{class:'qualification-final'},h('span',{text:'최종 판정'}),qualificationBadge(current.finalDecision)):null);
    const details=h('ul',{class:'qualification-checks'},checks.map(c=>h('li',{'data-verdict':c.verdict},
      h('div',{class:'qualification-check-head'},h('strong',{text:({AGE:'나이',TRAVEL:'거주지',TRAVEL_SOURCE:'거주지'}[c.code]||c.label)}),qualificationCheckBadge(c.verdict)),
      c.code==='AGE'&&assessment?.koreanAge!=null?h('p',{class:'qualification-age',text:'한국나이 '+assessment.koreanAge+'세'}):null,
      h('details',{},h('summary',{text:'판별 근거 보기'}),h('p',{text:c.detail})))));
    const advice=fieldAdvice?h('section',{class:'qualification-field-advice','aria-label':'학과·직종 참고 의견'},
      h('div',{class:'qualification-advice-heading'},h('strong',{text:'학과·직종 참고 의견'}),qualificationAdviceBadge(fieldAdvice.verdict)),
      h('p',{class:'muted',text:'시간 확보 가능성에 대한 참고 의견이며, 최종 합자 판정에는 반영하지 않습니다.'}),
      h('details',{},h('summary',{text:'분야 분석 의견 보기'}),h('p',{text:fieldAdvice.detail}))):null;
    clear(root).append(heading,h('p',{class:'muted',text:'합자 판별은 확인용이며 신규 신청의 자동 배정 여부에 영향을 주지 않습니다. 추천인이 배정 가능한 명부 한 명과 일치하면 바로 배정하고, 매칭되지 않는 신청은 검토 대상으로 보관합니다. 확정된 일보에 해당하는 신청도 검토 후 처리합니다.'}),assessment?h('p',{class:'qualification-reference muted',text:'신청일 '+assessment.referenceDate+' 기준 · '+(current.currentAssessment?'참고 판별: 나이·거주지 두 항목':'저장 당시 결과 · 현재 참고 기준은 나이·거주지 두 항목')}):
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
        ({AUTO_ASSIGN:'자동 배정',AUTO_EVALUATE:'접수 시 판별',EVALUATE:'다시 판별',HOLD:'구역 보류 배치',ASSIGN:'관리자 배정',CANCEL:'신청 취소',RESTORE:'검토 복원'}[e.action]||e.action)+' · '+e.reason)))));
  }
  function evidenceForm(){
    const f=current.evidence||{},birth=h('input',{value:f.birthAnswer||'',maxlength:64}),occupation=select(['학생','직장인','기타'],f.occupation||'기타'),
      job=h('input',{value:f.field||'',maxlength:200}),residence=h('input',{value:f.residence||'',maxlength:120}),
      why=h('input',{required:true,maxlength:1000,placeholder:'확인한 내용과 근거'});
    const travel=select([['','거주지와 등록 지역 기준 자동 연결'],['__unknown__','이동시간 확인 필요'],...(current.travelProfiles||[]).map(t=>[t.id,t.label])],f.travelProfileId||'');
    const travelInfo=h('div',{class:'muted'});
    function showTravel(){
      const t=current.travelProfiles.find(t=>t.id===travel.value);clear(travelInfo);
      if(!t){travelInfo.append('동·역·대학 표현을 가까운 등록 역 또는 대표역에 연결합니다. 출발 역 → 강동역 시간만 사용하며 집→역 도보·버스 접근시간은 제외합니다. 위치가 불명확하면 판별 결과에 확인 필요로 표시합니다.');return;}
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
          residence:residence.value,availability:f.availability||'',slots:{},travelProfileId:travel.value||null}}),{refreshDetail:false});}},
      h('p',{class:'muted',text:'신청 원본은 보존합니다. 이 화면에서 확인한 값은 판별 근거로 따로 저장됩니다.'}),
      h('div',{class:'qualification-grid'},field('생년월일·한국나이 응답',birth),field('직종',occupation),field('전공·직업 분야',job),field('거주지',residence)),
      h('p',{class:'muted',text:'합자 참고 결과는 나이·거주지로 판별하며 자동 배정 조건에는 반영하지 않습니다. 학과·직종 분석은 시간 확보 가능성에 대한 참고 의견으로 보관합니다.'}),
      field('이동시간 기준 자료',travel),travelInfo,
      field('확인·수정 사유',why),h('button',{type:'submit',class:'btn primary',text:'근거 저장·다시 판별'})));
  }
  function assignmentForm(){
    const date=h('input',{type:'date',value:assignmentDraft.date,max:today(),required:true}),district=select([['','구역 선택']],'',{required:true}),employee=select([['','인도자 선택']],'',{required:true}),
      why=h('textarea',{required:true,maxlength:1000,rows:2,placeholder:'배정 또는 취소 사유'},assignmentDraft.reason),message=h('p',{class:'muted',role:'status'}),
      section=h('section',{class:'qualification-assignment'}),assign=h('button',{type:'submit',class:'btn primary',text:'승인 후 찾B 등록',disabled:true});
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
    const hold=h('button',{type:'button',class:'btn',text:'구역 보류함에 넣기',onclick:()=>{
      if(!date.reportValidity()||!district.reportValidity()||!why.reportValidity())return;
      if(!validOptions){message.textContent='구역 목록을 먼저 확인해 주세요.';return;}
      const[regionCode,districtCode]=JSON.parse(district.value);
      void run(()=>ctx.api.put(endpoint+'/review',{action:'HOLD',revision:current.revision,reason:why.value,date:date.value,regionCode,districtCode}));
    }});
    const cancel=h('button',{type:'button',class:'btn danger',text:'신청 취소',onclick:()=>{if(!why.reportValidity())return;void run(()=>ctx.api.put(endpoint+'/review',{action:'CANCEL',revision:current.revision,reason:why.value}));}});
    section.append(h('h4',{text:'검토 및 배정'}),
      ...((current.currentAssessment||current.automatic)?.decision!=='O'?[notice('warn','합자 판별은 참고 정보입니다. 추천인·구역을 확인한 후 사유를 남겨 배정해 주세요.')]:[]),
      h('form',{onsubmit:e=>{e.preventDefault();if(!validOptions){message.textContent='선택한 일자의 명부를 먼저 확인해 주세요.';return;}if(!district.value||!employee.value){message.textContent='구역과 인도자를 선택해 주세요.';return;}const[regionCode,districtCode]=JSON.parse(district.value);
        void run(()=>ctx.api.put(endpoint+'/review',{action:'ASSIGN',revision:current.revision,reason:why.value,date:date.value,regionCode,districtCode,employeeId:employee.value}));}},
      h('div',{class:'qualification-grid'},field('일보 등록일',date),field('배정 구역',district),field('인도자',employee)),message,field('검토 사유',why),
      h('p',{class:'qualification-assignment-note muted',text:'구역 보류함에 넣으면 관리자승인 대기중으로 조회만 가능합니다. 인도자 없이도 구역을 먼저 정할 수 있으며, 추천인·대상자를 확인한 후 승인하면 찾B로 등록됩니다.'}),
      h('div',{class:'actions'},hold,assign,cancel)));
    return section;
  }
  try{current=await ctx.api.get(endpoint+'/qualification');render();}catch(e){root.append(notice('error',errorMessage(e)));}
}

/** Edited work fields are stored on the new target; original application answers stay intact. */
export function createResubmissionForm(ctx,{endpoint,optionsEndpoint,applicationId,revision,person={},targetOptions={},initialDate=today(),onSuccess,onRefresh}) {
  const date=h('input',{type:'date',value:initialDate,max:today(),required:true}),
    district=select([['','구역 선택']],'',{required:true}),employee=select([['','인도자 선택']],'',{required:true}),
    reason=h('textarea',{required:true,maxlength:1000,rows:2,placeholder:'다시 상신하는 사유'}),
    optionsMessage=h('p',{class:'muted',role:'status'}),feedback=h('div',{role:'status'}),
    fields=h('fieldset',{class:'resubmission-fields'}),submit=h('button',{type:'submit',class:'btn primary',text:'재상신',disabled:true});
  const information=h('div',{class:'target-entry-grid'},
    field('찾은 날짜 *',h('input',{name:'findDate',type:'date',value:initialDate,max:initialDate,required:true})),
    targetInformationFields(person,targetOptions),
    field('단계 *',select((targetOptions.stages||[]).map(s=>[s.code,s.name]),person.stageCode||'CB',{name:'stageCode',required:true})),
    h('fieldset',{class:'target-editor-milestones'},h('legend',{text:'단계별 최초 도달일'}),h('div',{class:'grid2'},milestones.map(([key,label])=>
      field(label,h('input',{name:key,type:'date',min:initialDate,max:initialDate}))))),
    field('탈락 사유',h('input',{name:'dropReason',maxlength:255})),field('교사',h('input',{name:'teacher',maxlength:100,value:person.teacher||''})),
    field('탈락 여부 *',select([['active','아니오 · 진행'],['dropped','예 · 탈락']],'active',{'data-lifecycle':'true'})),
    field('탈락일자',h('input',{name:'failDate',type:'date',min:initialDate,max:initialDate,disabled:true})),
    h('div',{class:'target-editor-full'},field('메모',h('textarea',{name:'notes',maxlength:250,rows:2},person.notes||''))));
  const lifecycle=information.querySelector('[data-lifecycle]'),failDate=information.querySelector('[name="failDate"]');
  failDate.closest('.field').hidden=true;
  lifecycle.addEventListener('change',()=>{const dropped=lifecycle.value==='dropped';failDate.disabled=!dropped;failDate.required=dropped;
    failDate.closest('.field').hidden=!dropped;if(dropped)failDate.value=date.value;});
  let seq=0,validOptions=false,touched=false,recommendationAttempted=false,saving=false,pendingRequest=null;
  const form=h('form',{class:'resubmission-form',onsubmit:async event=>{
    event.preventDefault();if(saving)return;
    if(!pendingRequest){
      if(!validOptions||!district.value||!employee.value){optionsMessage.textContent='선택한 일자의 구역과 인도자를 확인해 주세요.';return;}
      const[regionCode,districtCode]=JSON.parse(district.value);
      const entered=Object.fromEntries(new FormData(form));
      pendingRequest={requestId:crypto.randomUUID(),revision,date:date.value,regionCode,districtCode,employeeId:employee.value,reason:reason.value.trim(),form:entered};
    }
    saving=true;form.setAttribute('aria-busy','true');fields.disabled=true;submit.disabled=true;submit.textContent='재상신 중…';clear(feedback);
    try{
      const result=await ctx.api.post(endpoint,pendingRequest);
      if(!form.isConnected)return;
      submit.hidden=true;
      clear(feedback).append(notice('info','입력한 정보와 단계로 재상신했습니다.'));
      const targetLink=resubmissionTargetLink(ctx,result);if(targetLink)feedback.append(targetLink);
      try{await onSuccess?.(result);}catch(error){ctx.toast?.('재상신은 완료했습니다. 화면을 다시 조회해 주세요.','warn');}
    }catch(error){
      if(!form.isConnected)return;
      const uncertain=!error.status||error.status>=500;
      if(!uncertain){pendingRequest=null;fields.disabled=false;}
      clear(feedback).append(notice('error',errorMessage(error)),
        h('p',{class:'muted',text:uncertain?'완료 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도하면 중복 상신을 방지합니다.':'입력 내용을 확인해 주세요. 상태가 변경되었다면 다시 조회한 뒤 진행해 주세요.'}));
      if(!uncertain&&onRefresh)feedback.append(h('button',{type:'button',class:'btn',text:'상태 다시 확인',onclick:()=>void onRefresh()}));
      submit.textContent=uncertain?'같은 요청으로 재시도':'재상신';submit.disabled=false;
    }finally{saving=false;form.setAttribute('aria-busy','false');}
  }});
  async function options(){
    const request=++seq,chosenDistrict=district.value,chosenEmployee=employee.value;
    validOptions=false;submit.disabled=true;employee.disabled=true;
    if(!date.value){optionsMessage.textContent='재상신일을 선택해 주세요.';return;}
    const query=new URLSearchParams({date:date.value});
    if(applicationId)query.set('applicationId',applicationId);
    if(chosenDistrict){const[regionCode,districtCode]=JSON.parse(chosenDistrict);query.set('regionCode',regionCode);query.set('districtCode',districtCode);}
    optionsMessage.textContent='선택한 일자의 배정 명부를 확인하고 있습니다.';
    try{
      const data=await ctx.api.get(optionsEndpoint+'?'+query);
      if(request!==seq||!form.isConnected)return;
      const choices=new Set(data.districts.map(d=>JSON.stringify([d.regionCode,d.districtCode])));
      district.replaceChildren(h('option',{value:'',text:'구역 선택'}),...data.districts.map(d=>h('option',{value:JSON.stringify([d.regionCode,d.districtCode]),text:d.name})));
      district.value=choices.has(chosenDistrict)?chosenDistrict:'';
      const recommended=data.recommended,recommendedDistrict=recommended?JSON.stringify([recommended.regionCode,recommended.districtCode]):'';
      const useDefault=!touched&&!recommendationAttempted&&!chosenDistrict&&!chosenEmployee&&choices.has(recommendedDistrict);
      if(useDefault)district.value=recommendedDistrict;
      const employees=district.value?data.employees:[];
      employee.replaceChildren(h('option',{value:'',text:'인도자 선택'}),...employees.map(p=>h('option',{value:p.id,text:p.name+(p.className?' · '+p.className:'')})));
      const desired=useDefault?String(recommended.employeeId):chosenEmployee;
      employee.value=employees.some(p=>String(p.id)===desired)?desired:'';
      recommendationAttempted=true;
      optionsMessage.textContent=chosenEmployee&&!employee.value?'선택한 일자의 명부에 기존 인도자가 없어 다시 선택해 주세요.':
        useDefault?'구역·인도자를 기본 선택했습니다. 변경할 수 있습니다.':data.recommendationMessage||'선택한 일자의 권한 범위 내 명부를 사용합니다.';
      validOptions=true;employee.disabled=false;submit.disabled=false;
    }catch(error){if(request!==seq||!form.isConnected)return;optionsMessage.textContent=errorMessage(error);}
  }
  date.addEventListener('change',()=>{
    information.querySelectorAll('input[type="date"]').forEach(control=>{control.max=date.value;if(control.name!=='findDate')control.min=date.value;});
    information.querySelector('[name="findDate"]').value=date.value;
    void options();
  });
  district.addEventListener('change',()=>{touched=true;employee.value='';void options();});
  employee.addEventListener('change',()=>{touched=true;});
  fields.append(h('div',{class:'qualification-grid resubmission-grid'},field('재상신일',date),field('배정 구역',district),field('인도자 *',employee)),optionsMessage,information,
    h('button',{type:'button',class:'btn resubmission-roster-retry',text:'명부 다시 확인',onclick:()=>void options()}),field('재상신 사유',reason));
  form.append(h('p',{class:'resubmission-note muted',text:'입력한 정보와 단계로 새 대상자·콜링시트·전도일보를 만듭니다.'}),fields,feedback,h('div',{class:'actions'},submit));
  queueMicrotask(()=>void options());
  return form;
}

function resubmissionTargetLink(ctx,result){
  if(!ctx.me?.permissions?.dailyEvangelism?.read)return null;
  return h('a',{class:'btn primary',text:'전도일보에서 새 대상자 보기',...programLinkAttrs('dailyEvangelism',{
    tab:'targets',date:result.date,regionCode:result.regionCode,districtCode:result.districtCode,targetId:result.personId,
  })});
}

export async function mountApplicationResubmission(ctx,container,application,onChanged){
  if(!['applicationReview','yeobeakApplications'].includes(ctx.programId))return;
  const permission=ctx.programId==='applicationReview'?ctx.permissions:ctx.me?.permissions?.applicationReview;
  if(!permission?.access||!permission.read||!permission.write)return;
  const endpoint='/api/programs/applicationReview/items/'+encodeURIComponent(application.applicationId),
    section=h('section',{class:'ya-detail-group application-resubmission'}),body=h('div');
  section.append(h('h4',{text:'대상자 정보 입력 · 재상신'}),body);container.append(section);
  async function load(){
    clear(body).append(notice('info','재상신 가능 여부를 확인하고 있습니다.'));
    try{
      const data=await ctx.api.get(endpoint+'/resubmission');if(!section.isConnected)return;
      clear(body).append(h('p',{class:'muted',text:data.reason||'신청 취소·배정·대상자 단계와 관계없이 기존 신청 내용으로 새 대상자를 상신할 수 있습니다. 이전 대상자와 이력은 보존됩니다.'}));
      if(data.canResubmit)body.append(createResubmissionForm(ctx,{endpoint:endpoint+'/resubmit',optionsEndpoint:'/api/programs/applicationReview/assignment-options',
        applicationId:application.applicationId,revision:data.revision,person:data.form,targetOptions:data.options,onRefresh:load,onSuccess:result=>onChanged?.({resubmitted:result})}));
      if(data.history?.length)body.append(h('details',{},h('summary',{text:'재상신 이력 '+data.history.length+'건'}),
        h('ul',{},data.history.map(item=>h('li',{text:[item.date,item.reason].filter(Boolean).join(' · ')})))));
    }catch(error){if(section.isConnected)clear(body).append(notice('error',errorMessage(error)),h('button',{type:'button',class:'btn',text:'다시 확인',onclick:()=>void load()}));}
  }
  await load();
}
