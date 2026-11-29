import { errorMessage, field, h, select } from '../js/ui.js';
import { editor, input } from './business-ui.js';

export async function editActivityTime(ctx, id, initialDistrict, districts, refresh) {
  const api = '/api/programs/activities/time-segments';
  try {
    const row = id ? await ctx.api.get(api + '/' + encodeURIComponent(id)) : {};
    const linked = Boolean(Number(row.linkedReport));
    const picker = select(districts, id ? row.regionCode + '|' + row.districtCode : initialDistrict || districts[0]?.[0],
      { required:true, disabled:linked });
    const day = input('date',row.date || new Date(Date.now()+32400000).toISOString().slice(0,10),{type:'date',required:true,disabled:linked});
    const worker = select([], '', {name:'workerId', disabled:linked});
    const name = input('worker',row.worker || '',{maxlength:80,disabled:linked});
    const group = input('className',row.className || '',{maxlength:60,disabled:linked});
    let revision = 0, ready = linked;
    async function loadRoster(initial = false) {
      if (linked || !picker.value || !day.value) return;
      const stamp = ++revision;
      const [regionCode,districtCode]=picker.value.split('|');
      ready=false; worker.disabled=true;
      try {
        const list=await ctx.api.get(api+'/members?'+new URLSearchParams({regionCode,districtCode,date:day.value}));
        if (revision!==stamp) return;
        const options=[['','직접 입력'],...list.map(r=>[r.id,[r.name,r.className].filter(Boolean).join(' · ')])];
        worker.replaceChildren(...select(options,initial ? row.workerId || '' : '').children);
        ready=true;
      } catch(error) { if (revision===stamp) ctx.toast(errorMessage(error),'error'); }
      finally { if(revision===stamp) worker.disabled=false; }
    }
    picker.addEventListener('change',()=>loadRoster());
    day.addEventListener('change',()=>loadRoster());
    await loadRoster(true);
    if (!ctx.container.isConnected) return;
    const string=(key,label,attrs={})=>field(label,input(key,row[key] || '',attrs));
    const fields=[field('활동일',day),field('구역',picker),
      ...(linked ? [h('p',{class:'muted',text:'사후 보고에 연결된 활동입니다. 장소·시각·메모를 수정할 수 있습니다.'})] :
        [field('명부에서 활동자 선택',worker),field('직접 입력할 활동자명',name),field('반',group),
          field('활동 분류',input('classification2',row.classification2 || 'LB',{required:true,maxlength:20})),
          string('type','활동 종류',{maxlength:60}),string('sessionKey','세션',{maxlength:100})]),
      string('place','활동 장소',{required:true,maxlength:80}),
      string('startTime','시작 시각',{type:'time'}),string('endTime','종료 시각',{type:'time'}),
      field('메모',h('textarea',{name:'memo',maxlength:1000,rows:3,text:row.memo || ''}))];
    editor(ctx,id ? '활동 기록 수정' : '활동 기록 등록',fields,async values=>{
      if (!ready) throw new Error('구역 명부를 불러온 뒤 저장해 주세요.');
      const [regionCode,districtCode]=picker.value.split('|');
      const body={...values,regionCode,districtCode,revision:row.revision};
      if (id) await ctx.api.put(api+'/'+encodeURIComponent(id),body); else await ctx.api.post(api,body);
    },refresh);
  } catch(error) {ctx.toast(errorMessage(error),'error');}
}
