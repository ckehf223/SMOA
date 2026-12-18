import { clear,errorMessage,field,h,notice,select } from '../js/ui.js';

const PLACES=['잠실','건대','군자','천호'],DIRECTING=['커리어','멘탈 관리','아우라','아이덴티티'];
const PLANS=['여행','해외 유학 / 교환학생 / 워홀','직장 / 알바','대외 활동 (동아리 / 공모전 / 인턴십)','군입대','기타','없음'];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const action=(text,onclick,className='btn')=>h('button',{type:'button',class:className,text,onclick});
const pair=d=>JSON.stringify([d.regionCode,d.districtCode]);
const destinations={CALLING:'콜링시트만',DAILY:'전도일보 + 대상자 정보',ALL:'전체 (콜링시트 + 전도일보 + 대상자 정보)'};
const canWrite=ctx=>Boolean(ctx.permissions?.write);
export const canManageApplications=ctx=>ctx.me?.admin===true&&ctx.programId==='yeobeakApplications'&&canWrite(ctx);

function dialog(ctx,title,trigger){
  const body=h('div',{class:'ya-dialog-content'}),heading=h('h3',{text:title});
  const modal=h('dialog',{class:'panel ya-dialog ya-entry-dialog','aria-label':title,onclose:()=>{
    modal.remove();if(trigger?.isConnected)trigger.focus({preventScroll:true});
  }},h('header',{class:'ya-dialog-head'},heading,action('닫기',()=>modal.close())),body);
  ctx.container.append(modal);modal.showModal();return {modal,body};
}

export async function openApplicationEntry(ctx,base,trigger,onSaved){
  if(!canManageApplications(ctx))return;
  const {modal,body}=dialog(ctx,'신청서 신규 등록',trigger),feedback=h('div',{role:'status'});
  body.append(notice('info','등록한 신청서는 목록에만 저장됩니다. 상세의 업무배정에서 콜링시트, 전도일보와 대상자 정보, 전체 중 하나를 선택할 수 있습니다.'));
  const controls={};
  const input=(key,type='text',max=200,required=false)=>controls[key]=h('input',{name:key,type,maxlength:max,required,autocomplete:'off'});
  const choice=(key,values)=>controls[key]=select([['','선택'],...values],'',{name:key,required:true});
  const names=field('이름 *',input('name','text',80,true)),phone=field('연락처 *',input('phone','tel',64,true));
  const plans=h('fieldset',{class:'ya-plan-choices'},h('legend',{text:'1–2년 이내 계획 *'}),PLANS.map(value=>h('label',{},h('input',{type:'checkbox',name:'plans',value}),value)));
  const other=input('plansOther','text',400);
  const consent=controls.consented=h('input',{type:'checkbox',name:'consented'});
  const consentedAt=input('consentedAt','datetime-local');consentedAt.disabled=true;
  consent.addEventListener('change',()=>{consentedAt.disabled=!consent.checked;consentedAt.required=consent.checked;});
  const submittedAt=input('submittedAt','datetime-local',100,true);
  const localNow=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  submittedAt.value=localNow;consentedAt.value=localNow;
  const district=controls.district=select([['','구역 선택']],'',{name:'district'});
  const submit=h('button',{type:'submit',class:'btn primary',text:'신청서 등록',disabled:true});
  const fields=h('fieldset',{class:'ya-entry-fields'},h('div',{class:'ya-entry-grid'},
    field('접수 일시 *',submittedAt),field('관리 구역',district),names,phone,
    field('성별 *',choice('gender',['남','여'])),field('생년월일·나이 원문 *',input('birthDate','text',64,true)),
    field('거주지 *',input('residence','text',120,true)),field('선호 장소 *',choice('location',PLACES)),
    field('필요한 디렉팅 *',choice('directing',DIRECTING)),field('직종 *',choice('occupation',['학생','직장인','기타'])),
    field('공부·종사 분야 *',input('field','text',200,true)),field('가능 일정',input('availability','text',400)),
    field('추천인',input('referral','text',100)),field('기타 계획',other),plans,
    field('비고',controls.notes=h('textarea',{name:'notes',maxlength:2000,rows:3})),
    h('label',{class:'ya-entry-consent'},consent,'개인정보 수집·이용 동의를 받았음을 확인합니다.'),field('동의 일시',consentedAt)));
  let saving=false,pending,version;
  const form=h('form',{onsubmit:async event=>{
    event.preventDefault();if(saving)return;
    if(!pending){
      const selected=[...form.querySelectorAll('[name="plans"]:checked')].map(input=>input.value);
      if(!selected.length||selected.includes('없음')&&selected.length!==1||selected.includes('기타')&&!other.value.trim()){
        clear(feedback).append(notice('error','계획을 선택해 주세요. 없음은 단독으로 선택하고, 기타를 고르면 기타 계획을 입력해 주세요.'));return;
      }
      const answers=Object.fromEntries(['name','phone','gender','birthDate','residence','location','directing','occupation','field','availability','referral','notes'].map(key=>[key,controls[key].value.trim()]));
      answers.plans={selected,other:other.value.trim()};
      const [regionCode,districtCode]=district.value?JSON.parse(district.value):[null,null];
      pending={applicationId:crypto.randomUUID(),submittedAt:new Date(submittedAt.value).toISOString(),answers,
        consented:consent.checked,consentVersion:version,consentedAt:consent.checked?new Date(consentedAt.value).toISOString():null,regionCode,districtCode};
    }
    saving=true;fields.disabled=true;submit.disabled=true;clear(feedback);
    try{
      const result=await ctx.api.post(base+'/items',pending);
      modal.close();ctx.toast?.('신청서를 등록했습니다. 업무배정은 별도로 선택해 주세요.','ok');await onSaved(result);
    }catch(error){
      if(!modal.isConnected)return;
      const uncertain=!error.status||error.status>=500;
      if(!uncertain){pending=null;fields.disabled=false;}
      clear(feedback).append(notice('error',errorMessage(error)));
      submit.textContent=uncertain?'같은 신청서로 재시도':'신청서 등록';submit.disabled=false;
    }finally{saving=false;}
  }},fields,feedback,h('div',{class:'actions'},submit));
  body.append(form);
  try{
    const options=await ctx.api.get(base+'/entry-options');if(!modal.isConnected)return;
    version=options.consentVersion;
    district.replaceChildren(h('option',{value:'',text:options.unassignedAllowed?'구역 미지정':'구역 선택'}),...options.districts.map(d=>h('option',{value:pair(d),text:d.name})));
    district.required=!options.unassignedAllowed;
    if(!options.unassignedAllowed&&options.districts.length===1)district.value=pair(options.districts[0]);
    if(!version){clear(feedback).append(notice('error','신청서 동의 문구 설정을 확인해 주세요.'));return;}
    submit.disabled=false;
  }catch(error){clear(feedback).append(notice('error',errorMessage(error)));}
}

export async function mountApplicationActions(ctx,container,application,onChanged){
  if(!canWrite(ctx))return;
  const base='/api/programs/'+ctx.programId,endpoint=base+'/items/'+encodeURIComponent(application.applicationId);
  const section=h('section',{class:'ya-detail-group ya-management'}),message=h('div',{role:'status'}),buttons=h('div',{class:'actions'});
  section.append(h('h4',{text:'신청서 관리'}),message,buttons);container.append(section);
  let current;
  try{current=await ctx.api.get(endpoint+'/management');if(!section.isConnected)return;}
  catch(error){message.append(notice('error',errorMessage(error)));return;}
  const entry=canManageApplications(ctx);
  const repair=current.repair;
  const status={MISSING:'미등록',TRASHED:'삭제됨',ACTIVE:'등록됨'};
  const overview=repair?'콜링시트 '+status[repair.calling]+' · 전도일보 및 대상자 '+status[repair.daily]:'';
  section.insertBefore(h('p',{class:'muted',text:current.applied
    ?(overview||'업무 배정됨')+' · 신청서를 삭제해도 업무 자료는 유지됩니다.'
    :entry?'업무배정에서 보낼 곳을 선택해 주세요.':'총관리자의 업무배정을 기다리고 있습니다.'}),message);
  if(entry){
    const assign=action('업무배정',event=>openPublish(event.currentTarget),'btn primary');
    assign.disabled=!current.canApply;
    buttons.append(assign);
    if(!current.canApply)message.append(notice('warn',repair?.blocked||'개인정보 동의를 확인할 수 없어 배정할 수 없습니다.'));
  }
  const remove=action('신청서 삭제',async()=>{
    if(!confirm('신청서를 삭제할까요?\n신청서 목록에서 제거되며, 이미 반영한 전도일보·콜링시트·대상자 자료는 유지됩니다.'))return;
    remove.disabled=true;
    try{
      await ctx.api.del(endpoint,{revision:current.revision});
      const modal=container.closest('dialog');modal?.close();ctx.toast?.('신청서를 삭제했습니다.','ok');await onChanged({refreshDetail:false});
    }catch(error){clear(message).append(notice('error',errorMessage(error)));remove.disabled=false;}
  },'btn danger');buttons.append(remove);

  function openPublish(trigger){
    const {modal,body}=dialog(ctx,'신청서 업무배정',trigger);
    const date=h('input',{type:'date',value:today(),max:today(),min:application.submittedAt?.slice(0,10),required:true});
    const district=select([['','구역 선택']],'',{required:true}),employee=select([['','인도자 선택']],'',{required:true});
    const feedback=h('div',{role:'status'}),optionsStatus=h('p',{class:'muted',role:'status'});
    const destination=select([['','보낼 곳 선택'],...Object.entries(destinations)],'',{name:'destination',required:true});
    const help=notice('info','보낼 곳을 선택해 주세요.');
    const submit=h('button',{type:'submit',class:'btn primary',text:'업무배정',disabled:true});
    const assignment=h('div',{class:'ya-entry-grid'},field('반영 일자 *',date),field('구역 *',district),field('인도자 *',employee));
    const fields=h('fieldset',{class:'ya-entry-fields'},field('보낼 곳 *',destination),assignment);
    let seq=0,saving=false,ready=false,pending;
    function choose(){
      const value=destination.value;
      const needsRoster=!repair||(repair.daily==='MISSING'&&['ALL','DAILY'].includes(value));
      assignment.hidden=!needsRoster;
      for(const control of [date,district,employee])control.disabled=!needsRoster;
      optionsStatus.hidden=!needsRoster;
      const actions=[];
      if(repair){
        if(value&&value!=='DAILY'&&repair.calling!=='ACTIVE')actions.push('콜링시트 '+(repair.calling==='TRASHED'?'복구':'추가'));
        if(value&&value!=='CALLING'&&repair.daily!=='ACTIVE')actions.push('전도일보 및 대상자 '+(repair.daily==='TRASHED'?'복구':'추가'));
      }
      const needsBoth=repair?.daily==='TRASHED'&&value==='CALLING';
      const unchanged=repair&&value&&!actions.length;
      help.textContent=!value?'보낼 곳을 선택해 주세요.':needsBoth?'대상자를 먼저 복구하거나 전체를 선택해 주세요.':
        unchanged?'이미 등록된 자료입니다. 중복으로 추가되지 않습니다.':repair
        ?actions.join(' · ')+'. 기존 등록 자료와 이력은 그대로 유지합니다.'
        :destinations[value]+'에 등록합니다. 이후 누락된 자료만 추가하거나 복구할 수 있습니다.';
      submit.disabled=!value||needsBoth||Boolean(unchanged)||saving||(needsRoster&&!ready);
    }
    destination.addEventListener('change',choose);
    choose();
    const form=h('form',{onsubmit:async event=>{
      event.preventDefault();if(saving||submit.disabled)return;
      if(!pending){
        pending={revision:current.revision,destination:destination.value};
        if(!assignment.hidden){
          const [regionCode,districtCode]=JSON.parse(district.value);
          Object.assign(pending,{date:date.value,regionCode,districtCode,employeeId:employee.value});
        }
      }
      saving=true;fields.disabled=true;submit.disabled=true;clear(feedback);
      try{
        await ctx.api.post(endpoint+'/apply',pending);modal.close();ctx.toast?.(destinations[pending.destination]+' 반영을 완료했습니다.','ok');await onChanged({});
      }catch(error){
        if(!modal.isConnected)return;const uncertain=!error.status||error.status>=500;
        if(!uncertain){pending=null;fields.disabled=false;}
        clear(feedback).append(notice('error',errorMessage(error)));submit.textContent=uncertain?'같은 요청으로 재시도':'업무배정';submit.disabled=false;
      }finally{saving=false;}
    }} ,overview?h('p',{text:overview}):null,fields,help,optionsStatus,feedback,h('div',{class:'actions'},submit));
    body.append(form);
    async function options(){
      const request=++seq,chosen=district.value,chosenEmployee=employee.value;ready=false;submit.disabled=true;
      const query=new URLSearchParams({date:date.value});if(chosen){const[r,d]=JSON.parse(chosen);query.set('regionCode',r);query.set('districtCode',d);}
      optionsStatus.textContent='선택한 일자의 인도자 명부를 확인하고 있습니다.';
      try{
        const data=await ctx.api.get(base+'/entry-options?'+query);if(request!==seq||!form.isConnected)return;
        district.replaceChildren(h('option',{value:'',text:'구역 선택'}),...data.districts.map(d=>h('option',{value:pair(d),text:d.name})));
        district.value=data.districts.some(d=>pair(d)===chosen)?chosen:'';
        employee.replaceChildren(h('option',{value:'',text:'인도자 선택'}),...data.employees.map(m=>h('option',{value:m.id,text:m.name+(m.className?' · '+m.className:'')})));
        employee.value=data.employees.some(m=>m.id===chosenEmployee)?chosenEmployee:'';
        ready=true;choose();optionsStatus.textContent='권한이 있는 구역과 해당 일자의 명부를 사용합니다.';
      }catch(error){if(request===seq&&form.isConnected){optionsStatus.textContent=errorMessage(error);choose();}}
    }
    date.addEventListener('change',()=>void options());district.addEventListener('change',()=>{employee.value='';void options();});
    if(!repair||repair.daily==='MISSING')void options();
  }
}
