import { clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { action } from './business-ui.js';
import { cumulativeSelection, downloadPair } from './daily-workbook-files.js';
import { dailyImport } from './daily-workbook-import.js';
import { review } from './daily-workbook-ui.js';
import { districtTitle, parse } from '/assets/daily/daily-area-report.js';
import { collect, activityHeaders } from '/assets/daily/daily-area-collect.js';
import { mountActivityWorkbooks } from './daily-activity-workbook.js';
import { conversionSettings } from './daily-conversion-settings.js';

const api='/api/programs/daily';
const match=x=>String(x||'').normalize('NFKC').replace(/\s/g,'').replace(/^(\d+)구역$/,'$1');
const today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const mask=x=>String(x||'').replace(/(?<!\d)(?:\+82[- ]?10|01[016789])[- ]?\d{3,4}[- ]?\d{4}(?!\d)/gu,v=>'끝 네 자리 '+v.replace(/\D/g,'').slice(-4));

function cells(row) {
  const values={};
  for(const [name,value] of Object.entries(row)) {
    if(value===null || value===undefined || value==='')continue;
    if(value instanceof Date)values[name]=value.toISOString().slice(0,10);
    else if(name==='찾기시간'&&typeof value==='number'){
      const min=Math.round(value*60);
      values[name]=String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
    } else values[name]=String(value);
  }
  return values;
}

function textFile(textarea, invalidate, state) {
  const file=h('input',{type:'file',accept:'.txt,.tsv,text/plain'});
  file.addEventListener('change',async()=>{
    const chosen=file.files[0];
    if(!chosen)return;
    try {
      if(chosen.size>2*1024*1024)throw Error('2MB 이하의 일보 텍스트를 선택하세요.');
      const bytes=await chosen.arrayBuffer();
      if(file.files[0]!==chosen)return;
      let original;
      try{original=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch{original=new TextDecoder('euc-kr').decode(bytes);}
      if(original.length>textarea.maxLength)throw Error('일보 원문 길이를 확인하세요.');
      textarea.value=original;invalidate();
    } catch(err){state.append(notice('error',errorMessage(err)));}
  });
  return file;
}

function convert(parsed, districtList, area, context, customOrder){
  const direct=context.members.filter(m=>!m.district);
  const root={id:area.regionCode,name:area.regionName,type:'지역',active:true,leaderId:direct.length===1?direct[0].id:''};
  const nodes=[root,...districtList.map(d=>({id:'D:'+d.districtCode,parentId:root.id,name:d.districtName,reportRegion:d.districtName,type:'구역',active:true}))];
  const members=context.members.map(m=>({id:m.id,code:m.id,name:m.name,className:m.className,
    unitId:m.district?'D:'+m.district:root.id,status:'active'}));
  const order=customOrder.length?customOrder:context.members.map(m=>({part:area.regionName,district:m.districtName,className:m.className,name:m.name}));
  const ws={organization:{nodes,members},people:context.people};
  const original=collect(ws,parsed,root.id,order,context.policy);
  const entries=[],lineBySheet=new Map();
  const changes=new Map(original.cumulativeChanges.map(change=>[change.row,change]));
  function add(sheet,district,values){
    const line=(lineBySheet.get(sheet)??1)+1;lineBySheet.set(sheet,line);
    const change=changes.get(values);
    entries.push({sheet,line,region:area.regionName,district,values:cells(values),
      ...(change && {detailDate:change.detailDate,explicitPhone:change.explicitPhone})});
  }
  for(const row of original.activityRows) {
    add('활동자',row[1],Object.fromEntries(activityHeaders.map((k,i)=>[k,row[i]])));
  }
  for(const row of original.findingRows)add('찾기',row['  구역'],row);
  for(const row of original.updateRows)add('업데이트',row['  구역'],row);
  return {date:original.date,rows:entries,activityDistricts:[...original.activityDistricts],warnings:original.warnings,summary:original.summary,activeCount:original.counts.활동자};
}

export async function mountDailyWorkbooks(ctx) {
  const districts=await ctx.api.get(api+'/options');
  if (!districts.length) {ctx.container.append(notice('info','조회 가능한 구역이 없습니다.'));return;}
  const regions=[...new Map(districts.map(d=>[d.regionCode,d.regionName])).entries()];
  const region=select([['','명부에서 자동 확인'],...regions],'');
  const year=h('input',{type:'number',min:1900,max:9999,value:today().slice(0,4),required:true});
  const raw=h('textarea',{rows:12,maxlength:1000000,spellcheck:'false',placeholder:'<1구역 일일보고>부터 마지막 구역까지 이어서 붙여넣으세요.'});
  const state=h('div',{'aria-live':'polite'}),result=h('div',{class:'daily-wb-stack'}),staged=h('div'),links=h('div');
  const pair=downloadPair(ctx,links),fields=new Map(),districtGrid=h('div',{class:'daily-wb-districts'});
  const allowed=()=>districts.filter(d=>!region.value || d.regionCode===region.value);
  const separate=h('div',{class:'daily-wb-stack',hidden:true},h('p',{class:'muted',text:'입력한 구역만 변환합니다.'}),districtGrid);
  const combined=h('div',{class:'daily-wb-stack'},field('일보 원문',raw),field('텍스트 파일 불러오기',textFile(raw,invalidate,state)));
  let mode='all',generation=0,busy=false;
  function invalidate() {generation++; clear(state);clear(result);clear(staged);pair.discard();}
  function districtFields() {
    clear(districtGrid);
    for(const district of new Set(allowed().map(d=>d.districtName))) {
      if (!fields.has(district)) {
        const input=h('textarea',{rows:5,maxlength:1000000,spellcheck:'false'});
        const picker=textFile(input,invalidate,state);picker.setAttribute('aria-label',district+' 일보 텍스트 파일 불러오기');
        fields.set(district,{input,panel:h('div',{},field(district+' 일보원문',input),picker)});
      }
      districtGrid.append(fields.get(district).panel);
    }
  }
  const toggles=[['all','일보 전체 붙여넣기'],['districts','구역별로 입력']].map(([key,label])=>{
    const button=action(label,()=>{if(mode===key)return;mode=key;syncMode();invalidate();});
    return {key,button};
  });
  function syncMode(){
    for(const {key,button} of toggles)button.setAttribute('aria-pressed',String(mode===key));
    combined.hidden=mode!=='all';separate.hidden=mode==='all';
  }
  districtFields();syncMode();
  region.addEventListener('change',districtFields);
  const settings=await conversionSettings(ctx,invalidate,textFile);
  const selection=cumulativeSelection(()=>{invalidate();syncSubmit();});
  const submit=h('button',{type:'submit',class:'btn primary'});
  function syncSubmit(){
    submit.disabled=busy;
    submit.textContent=ctx.permissions.export?(selection.paired()?'일보·누적 엑셀 저장':'변환 후 엑셀 저장'):'변환 미리보기';
  }
  syncSubmit();
  function sourceText() {
    if(mode==='all')return raw.value.trim();
    return Array.from(new Set(allowed().map(d=>d.districtName))).flatMap(district=>{
      const entry=fields.get(district).input.value.trim();
      if(!entry)return [];
      const titles=entry.split(/\r\n?|\n/u).map(districtTitle).filter(Boolean);
      if(titles.length>1)throw Error(district+' 칸에 일보 제목이 여러 개 있습니다. 전체 붙여넣기 방식을 이용하세요.');
      if(titles.length && match(titles[0])!==match(district))throw Error(district+' 칸에 '+titles[0]+' 일보가 들어 있습니다.');
      return [titles.length?entry:'<'+district+' 일일보고>\n'+entry];
    }).join('\n\n');
  }
  function resolveRegion(reports) {
    const valid=regions.map(([code])=>code).filter(code=>(!region.value || code===region.value) &&
      reports.every(r=>districts.some(d=>d.regionCode===code && match(d.districtName)===match(r.district))));
    if(!valid.length)throw Error('명부의 구역명과 원문의 구역을 확인하세요.');
    if(valid.length>1)throw Error('같은 이름의 구역이 여러 지역에 있습니다. 지역을 선택하세요.');
    return districts.filter(d=>d.regionCode===valid[0]);
  }
  const current=serial=>generation===serial && ctx.container.isConnected;
  async function run(event){
    event.preventDefault();
    if(busy)return;
    if(!year.reportValidity())return;
    invalidate();const serial=generation;
    busy=true;syncSubmit();
    try {
      const {reports,warnings}=parse(sourceText(),Number(year.value),{slashLayouts:settings.layouts(),preserveGospelStages:true});
      if(!reports.length)throw Error(warnings[0] || '구역 제목과 보고일이 있는 원문을 입력하세요.');
      if(new Set(reports.map(r=>r.date)).size!==1)throw Error('한 번에 같은 보고일의 원문을 입력하세요.');
      const scoped=resolveRegion(reports),matched=reports.map(r=>{
        const candidates=scoped.filter(d=>match(d.districtName)===match(r.district));
        if(candidates.length!==1)throw Error('명부에서 구역을 한 곳으로 확인할 수 없습니다.');
        r.district=candidates[0].districtName;return candidates[0];
      });
      const date=reports[0].date, regionCode=scoped[0].regionCode;
      const targetNames=[...new Set(reports.flatMap(report=>report.changes.map(change=>change.name)))];
      const [context,order]=await Promise.all([ctx.api.post(api+'/workbook/context',{
        region:regionCode,date,districts:[...new Set(matched.map(d=>d.districtCode))],targetNames
      }),settings.order(regionCode,date)]);
      if(!current(serial))return;
      const out=convert({reports,warnings},scoped,matched[0],context,order);
      const request={region:regionCode,time:false,data:{date:out.date,rows:out.rows,summary:out.summary,activityDistricts:out.activityDistricts}};
      show(out,request,serial);
      if(ctx.permissions.export) {
        if(selection.paired()) {
          const body=new FormData();body.append('report',new Blob([JSON.stringify(request)],{type:'application/json'}));
          await pair.save('cumulative',selection.attach(body),out.date,()=>current(serial));
        } else {
          const filename='일보분석-'+out.date+'.xlsx';
          await ctx.api.download(api+'/export/clean.xlsx',filename,request);
          if(current(serial))links.append(notice('success',filename+' 다운로드를 시작했습니다.'));
        }
      }
    } catch(err){if(current(serial))state.append(notice('error',mask(errorMessage(err))));}
    finally{busy=false;syncSubmit();}
  }
  function show(out,request,serial){
    const count=sheet=>out.rows.filter(r=>r.sheet===sheet).length;
    result.append(h('p',{class:'daily-wb-note',text:out.date+' · 활동자 '+out.activeCount+'명 · 명부 '+count('활동자')+'명 · 찾기 '+count('찾기')+'건 · 업데이트 '+count('업데이트')+'건'}));
    if(out.warnings.length)result.append(h('details',{class:'daily-wb-note',open:true},h('summary',{text:'확인할 일보 항목 '+out.warnings.length+'건'}),
      h('ul',{},out.warnings.slice(0,150).map(w=>h('li',{text:mask(w)})))));
    const detail=h('details',{class:'daily-wb-note daily-wb-settings'},h('summary',{text:'정리본 미리보기'}));
    for(const sheet of ['활동자','찾기','업데이트']){
      const items=out.rows.filter(r=>r.sheet===sheet);
      const columns=sheet==='활동자'?['구역','반','이름','활동여부']:['단계','대상자','인도자','찾B','탈락','탈락사유'];
      detail.append(h('details',{},h('summary',{text:sheet+' '+items.length+'건'}),
        table(columns.map(key=>({label:key,render:r=>mask(r.values[key])})),items.slice(0,200))));
    }
    if(out.summary)detail.append(h('details',{},h('summary',{text:'활동자보고'}),h('pre',{class:'daily-wb-report',text:out.summary.map(mask).join('\n\n')})));
    result.append(detail);
    if(ctx.permissions.write) {
      const preview=action('자료 반영 미리보기',async()=>{
        if(preview.disabled || !current(serial))return;
        preview.disabled=true;clear(staged);
        try{
          const response=await ctx.api.post(api+'/workbook/preview-text',request);
          if(current(serial))review(ctx,staged,response,{date:out.date,current:()=>current(serial)});
        }catch(err){if(current(serial))state.append(notice('error',mask(errorMessage(err))));}
        finally{preview.disabled=false;}
      });
      result.append(h('div',{},preview));
    }
  }
  const upload=ctx.permissions.write || ctx.permissions.export ? dailyImport(ctx,districts,regions) : null;
  const form=h('form',{class:'daily-conversion-form daily-wb-stack',onsubmit:run},
    h('div',{class:'daily-wb-modes',role:'group','aria-label':'일보 입력 방식'},toggles.map(t=>t.button)),
    h('div',{class:'daily-wb-fields'},field('보고 연도',year),field('지역',region)),
    ...settings.panel,combined,separate,ctx.permissions.export?selection.panel:null,h('div',{},submit),state,links,result,staged);
  [raw,separate,region,year].forEach(node=>node.addEventListener('input',invalidate));
  ctx.container.append(h('section',{class:'panel daily-conversion-panel'},
    h('header',{class:'daily-wb-head'},
      h('div',{},h('h2',{text:'구역 일보 통합 변환'}),h('p',{text:'활동자, 찾기, 업데이트, 활동자보고를 한 엑셀에 만듭니다.'})),upload?.button),form));
  if(upload){ctx.container.append(upload.picker,upload.dialog);if(ctx.initialQuery?.get('import')==='clean')upload.show();}
  const activity=h('div');ctx.container.append(activity);
  await mountActivityWorkbooks(ctx,activity,districts);
}
