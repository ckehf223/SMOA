import { errorMessage, field, h, select } from '../js/ui.js';
import { editor, input } from './business-ui.js';

const milestones = [['manpikDate','만픽'], ['findADate','찾A'], ['habBDate','합B'], ['habADate','합A'], ['youngTtaDate','영따'], ['bokshinDate','복신'], ['cardReceivedDate','신카접수'], ['centerRegisteredDate','센터등록']];

/** Both entry points save the same person and use the permissions of the open program. */
export async function openTargetEditor(ctx, initial, id, refresh) {
  const api = '/api/programs/' + encodeURIComponent(ctx.programId) + '/target-editor';
  const date = initial.date || new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  const scope = { date, regionCode: initial.regionCode || '', districtCode: initial.districtCode || '' };
  try {
    const getOptions = () => ctx.api.get(api + '/options?' + new URLSearchParams(scope));
    let options = await getOptions();
    if (!scope.districtCode && options.districts.length) {
      scope.regionCode = options.districts[0].regionCode;
      scope.districtCode = options.districts[0].districtCode;
      options = await getOptions();
    }
    if (!scope.districtCode) throw new Error('대상자를 등록할 구역이 없습니다.');
    const path = api + '/items' + (id ? '/' + encodeURIComponent(id) : '');
    const person = id ? await ctx.api.get(path + '?' + new URLSearchParams(scope)) : {};
    if (!ctx.container.isConnected) return;
    function choices(name, rows, value = person[name] || '', attrs = {}) {
      const pairs = rows.map(row => [String(row.code ?? row.id), row.name]);
      if (value && !pairs.some(([key]) => key === value)) pairs.push([value, value === person.employeeId ? person.employeeName || value : value]);
      return select([['', '선택'], ...pairs], value, { name, ...attrs });
    }
    const picker = select(options.districts.map(row => [JSON.stringify([row.regionCode,row.districtCode]), [row.regionName,row.name].filter(Boolean).join(' / ')]),
      JSON.stringify([scope.regionCode,scope.districtCode]), { disabled: Boolean(id) });
    const worker = choices('employeeId',options.members,person.employeeId || '',{required: !id});
    let rosterReady = true, sequence = 0;
    picker.addEventListener('change', async () => {
      const revision = ++sequence;
      [scope.regionCode,scope.districtCode] = JSON.parse(picker.value);
      worker.disabled = true; rosterReady = false;
      worker.replaceChildren();
      try {
        const updated = await getOptions();
        if (sequence !== revision) return;
        worker.replaceChildren(...choices('employeeId',updated.members,'').children);
        rosterReady = true;
      } catch (error) { if (sequence === revision) ctx.toast(errorMessage(error),'error'); }
      finally { if (sequence === revision) worker.disabled = false; }
    });
    const text = (key,label,attributes = {}) => field(label,input(key,person[key] ?? '',attributes));
    const fields = [
      field('구역',picker), field('인도자',worker), text('name','대상자명',{ required:true,maxlength:100 }),
      field('단계',choices('stageCode',options.stages,person.stageCode || options.stages[0]?.code,{disabled:Boolean(person.failDate),required:true})),
      field('분류1',choices('type1',options.type1)), field('분류2',choices('type2',options.type2.length ? options.type2 :
        ['노방','소셜링','온라인','세미나','기타'].map(name=>({name,code:name})))),
      field('찾B 날짜',input('findDate',id ? person.findDate || '' : date,{type:'date',max:date,required:!id})),
      text('foundTime','찾은 시간',{type:'time'}), text('place','찾기 장소',{maxlength:80}), text('tool','사용 도구',{maxlength:100}),
      field('성별',choices('gender',options.genders.length ? options.genders : ['남','여','미상'].map(name=>({name,code:name})))),
      text('age','나이·생년월일',{maxlength:50}), text('phone','연락처',{type:'tel',autocomplete:'off',maxlength:30}),
      text('residence','거주지',{maxlength:120}),text('teacher','상담사·교사',{maxlength:100}),
      h('details',{},h('summary',{text:'단계별 날짜'}),...milestones.map(([key,label]) => text(key,label,{type:'date'}))),
      field('메모',h('textarea',{name:'notes',maxlength:250,rows:3,text:person.notes || ''})),
    ];
    editor(ctx,id ? '대상자 수정' : '대상자 등록',fields, async values => {
      if (!rosterReady) throw new Error('구역 명부를 불러온 뒤 저장해 주세요.');
      const body = {...values,...scope,revision:person.revision};
      for (const [key] of milestones) if ((body[key] || '') === (person[key] || '')) delete body[key];
      if (id && (body.phone || '') === (person.phone || '')) delete body.phone;
      if (id) await ctx.api.put(path,body); else await ctx.api.post(path,body);
    },refresh);
  } catch (error) { ctx.toast(errorMessage(error),'error'); }
}
