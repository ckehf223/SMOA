import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { action } from './business-ui.js';
import { cumulativeSelection, downloadPair } from './daily-workbook-files.js';
import { review } from './daily-workbook-ui.js';

const api='/api/programs/daily';
const today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);

export function dailyImport(ctx, districts, regions) {
  const picker=h('input',{type:'file',accept:'.xlsx',hidden:true,'aria-label':'정리본 엑셀'});
  const name=h('p',{class:'muted'});
  const choose=action('정리본 엑셀 선택',()=>picker.click());
  const options=h('fieldset',{class:'daily-wb-stack'}, h('legend',{text:'가져오기 조건'}));
  const date=h('input',{type:'date',value:today(),required:true});
  const area=select(regions,regions[0][0]), fallback=select([]), checks=h('div',{class:'daily-wb-checks',role:'group','aria-label':'가져올 시트'});
  function districtChoices() {
    const rows=districts.filter(d=>d.regionCode===area.value).map(d=>[d.districtName,d.districtName]);
    const choices=select([['','파일의 구역 사용'],...rows]);
    fallback.replaceChildren(...choices.children); fallback.value='';
  }
  districtChoices();
  area.addEventListener('change',districtChoices);
  options.append(h('div',{class:'daily-wb-fields'},field('보고일',date),field('지역',area),field('기본 구역',fallback)),checks);
  const state=h('div',{'aria-live':'polite'}), previewArea=h('div',{class:'daily-wb-stack','aria-live':'polite'}), links=h('div');
  const pair=downloadPair(ctx,links);
  const apply=action('선택한 시트 반영',null,'primary');
  let currentFile=null, inspected=false, revision=0, saving=false, selectionId=0, exportRevision=0;
  const selected=()=>Array.from(checks.querySelectorAll('input:checked'),box=>box.value);
  function ready(){return inspected && Boolean(date.value && selected().length);}
  function sync() {
    preview.disabled=!ready(); exportButton.disabled=!ready() || saving;
  }
  function invalidate() {
    revision++; clear(state); clear(previewArea); pair.discard();
    apply.disabled=true;apply.onclick=null;sync();
  }
  function formData(key) {
    if(!ready())throw Error('보고일과 가져올 시트를 확인하세요.');
    const body=new FormData(); body.append(key,currentFile); body.append('date',date.value);body.append('region',area.value);body.append('district',fallback.value);
    selected().forEach(sheet=>body.append('sheets',sheet));
    return body;
  }
  const preview=action('미리보기',async()=>{
    invalidate();const serial=revision;preview.disabled=true;
    try {
      const response=await ctx.api.post(api+'/workbook/preview',formData('file'));
      if(serial===revision) review(ctx,previewArea,response,{date:date.value,applyButton:apply,current:()=>serial===revision});
    } catch(err){if(serial===revision)state.append(notice('error',errorMessage(err)));}
    finally{if(serial===revision)sync();}
  });
  const base=cumulativeSelection(()=>{exportRevision++;pair.discard();clear(state);},true);
  const exportButton=action('일보·누적 엑셀 저장',async()=>{
    if(saving || !ready())return;
    saving=true;sync();pair.discard();clear(state);
    const serial=revision, exportSerial=exportRevision;
    try {await pair.save('from-clean',base.attach(formData('clean')),date.value,()=>serial===revision && exportSerial===exportRevision && dialog.open);}
    catch(err){if(serial===revision)state.append(notice('error',errorMessage(err)));}
    finally{saving=false;sync();}
  });
  const exports=ctx.permissions.export?h('details',{class:'daily-wb-note daily-wb-settings'},
    h('summary',{text:'일보·누적 엑셀 저장'}),h('div',{class:'daily-wb-stack'},base.panel,h('div',{},exportButton),links)):null;
  const close=action('닫기',()=>dialog.close());
  const dialog=h('dialog',{class:'daily-wb-dialog','aria-labelledby':'daily-wb-import-heading'},
    h('header',{},h('div',{},h('h2',{id:'daily-wb-import-heading',text:'일보 정리본 가져오기'}),name),choose),
    h('div',{class:'daily-wb-dialog-body daily-wb-stack'},options,ctx.permissions.write?h('div',{},preview):null,state,previewArea,exports),
    h('footer',{class:'daily-wb-row'},close,ctx.permissions.write?apply:null));
  function show() {if(!dialog.open && dialog.isConnected)dialog.showModal();}
  const button=action('일보 정리본 가져오기',()=>picker.click());
  button.prepend(icon('upload'));
  options.addEventListener('input',invalidate);
  dialog.addEventListener('close',()=>{
    selectionId++;currentFile=null;inspected=false;picker.value='';clear(checks);name.textContent='';
    date.value=today();base.reset();if(exports)exports.open=false;invalidate();button.focus();
  });
  window.addEventListener('smoa:navigation',()=>{selectionId++;revision++;if(dialog.open)dialog.close();},{once:true});
  picker.addEventListener('change',async()=>{
    if(!picker.files[0]) return;
    const file=picker.files[0];currentFile=file;inspected=false;
    const serial=++selectionId; clear(checks);invalidate();name.textContent=file.name;
    const priorDate=date.value;
    show();
    state.append(notice('info','정리본의 보고일과 시트를 확인하고 있습니다.'));
    try {
      if(file.size>15*1024*1024)throw Error('15MB 이하의 일보 정리본을 선택하세요.');
      const body=new FormData();body.append('file',file);
      const info=await ctx.api.post(api+'/workbook/inspect',body);
      if(selectionId!==serial)return;
      clear(state);inspected=true;
      if(date.value===priorDate && (info.date || info.monthDay))date.value=info.date || (priorDate || today()).slice(0,4)+'-'+info.monthDay;
      if(!info.date)state.append(notice('info',info.monthDay?'활동자보고에서 월·일을 읽었습니다. 보고 연도를 확인하세요.':'보고일을 확인해 주세요.'));
      for(const sheet of ['활동자','찾기','업데이트'].filter(s=>info.sheets.includes(s))) {
        checks.append(h('label',{},h('input',{type:'checkbox',value:sheet,checked:true}),sheet));
      }
      sync();
    } catch(err){if(selectionId===serial)clear(state).append(notice('error',errorMessage(err)));}
  });
  apply.disabled=true;sync();
  return {button,picker,dialog,show};
}
