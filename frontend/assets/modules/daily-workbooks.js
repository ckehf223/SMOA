import { clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { action } from './business-ui.js';
import { review } from './daily-workbook-ui.js';
import { districtTitle, parse } from '/assets/daily/daily-area-report.js';
import { collect, activityHeaders } from '/assets/daily/daily-area-collect.js';
import { mountActivityWorkbooks } from './daily-activity-workbook.js';
import { conversionSettings } from './daily-conversion-settings.js';

const api='/api/programs/daily';
const fileInput=()=>h('input',{type:'file',accept:'.xlsx'});
const match=x=>String(x||'').normalize('NFKC').replace(/\s/g,'').replace(/^(\d+)구역$/,'$1');
const today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const mask=x=>String(x||'').replace(/(?<!\d)(?:\+82[- ]?10|01[016789])[- ]?\d{3,4}[- ]?\d{4}(?!\d)/gu,v=>'끝 네 자리 '+v.replace(/\D/g,'').slice(-4));

function cumulativeControls(ctx, route, prepare, status) {
  const base=fileInput(),password=h('input',{type:'password',autocomplete:'off',maxlength:256});
  const button=action('새 누적 엑셀 다운로드',async()=>{
    button.disabled=true;clear(status);
    try {
      const {body,date}=prepare();
      const file=base.files[0];
      if(file) {body.append('file',file);body.append('password',password.value);}
      await ctx.api.download(api+route,'누적-'+date+'.xlsx',body);
    }catch(err){status.append(notice('error',mask(errorMessage(err))));}
    finally{button.disabled=false;}
  });
  const passwordField=field('엑셀 열기 비밀번호',password);
  passwordField.hidden=true;
  base.addEventListener('change',()=>{
    password.value='';
    passwordField.hidden=!base.files[0];
    button.textContent=base.files[0]?'기존 파일에 반영한 누적 엑셀 다운로드':'새 누적 엑셀 다운로드';
  });
  return h('div',{class:'filters'},field('기존 누적 엑셀 (선택)',base),passwordField,button);
}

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
  if(!districts.length){ctx.container.append(notice('info','조회 가능한 구역이 없습니다.'));return;}
  const regions=[...new Map(districts.map(d=>[d.regionCode,d.regionName])).entries()];
  const region=select(regions,regions[0][0]);
  const mode=select([['all','전체 원문'],['districts','구역별 원문']],'all');
  const year=h('input',{type:'number',min:1900,max:9999,value:today().slice(0,4),required:true});
  const raw=h('textarea',{rows:9,maxlength:1000000,spellcheck:'false',placeholder:'구역 제목과 날짜가 있는 전도일보 원문을 붙여넣으세요.'});
  const separate=h('div',{class:'grid2'}),state=h('div',{'aria-live':'polite'}),result=h('div'),staged=h('div');
  let generation=0;
  const visible=()=>districts.filter(d=>d.regionCode===region.value);
  const perDistrict=new Map();
  function invalidate(){generation++;clear(state);clear(result);clear(staged);}
  function districtFields(){
    clear(separate);perDistrict.clear();
    for(const d of visible()){
      const value=h('textarea',{rows:4,maxlength:1000000,spellcheck:'false',placeholder:d.districtName+' 전도일보'});
      separate.append(h('div',{},field(d.districtName,value),field(d.districtName+' 원문 파일',textFile(value,invalidate,state))));perDistrict.set(d.districtName,value);
    }
  }
  const combined=h('div',{},raw,field('전체 원문 파일',textFile(raw,invalidate,state)));
  function sync(){separate.hidden=mode.value==='all';combined.hidden=mode.value!=='all';invalidate();}
  districtFields();sync();
  const settings=await conversionSettings(ctx,invalidate,textFile);
  const preview=action('변환 미리보기',async()=>{
    invalidate();const serial=generation;
    try {
      let source=raw.value.trim();
      if(mode.value==='districts') source=[...perDistrict].flatMap(([district,input])=>{
        const text=input.value.trim();
        if(!text)return [];
        const titles=text.split(/\r\n?|\n/u).map(districtTitle).filter(Boolean);
        if(titles.length>1)throw Error(district+' 칸에 일보 제목이 여러 개 있습니다. 전체 원문을 이용하세요.');
        if(titles.length && match(titles[0])!==match(district))throw Error(district+' 칸에 '+titles[0]+' 일보가 들어 있습니다.');
        return [titles.length?text:`<${district} 일일보고>\n${text}`];
      }).join('\n\n');
      const {reports,warnings}=parse(source,Number(year.value),{slashLayouts:settings.layouts()});
      if(!reports.length)throw Error(warnings[0]||'구역 제목과 보고일이 있는 원문을 입력하세요.');
      if(new Set(reports.map(r=>r.date)).size!==1)throw Error('한 번에 같은 보고일의 원문을 입력하세요.');
      const matched=reports.map(r=>{
        const found=visible().filter(d=>match(d.districtName)===match(r.district));
        if(found.length!==1)throw Error('선택한 지역의 구역명과 원문의 구역을 확인하세요.');
        r.district=found[0].districtName;
        return found[0];
      });
      const date=reports[0].date;
      const targetNames=[...new Set(reports.flatMap(report=>report.changes.map(change=>change.name)))];
      const [context,order]=await Promise.all([ctx.api.post(api+'/workbook/context',{
        region:region.value,date,districts:matched.map(d=>d.districtCode),targetNames
      }),settings.order(region.value,date)]);
      if(serial!==generation)return;
      const output=convert({reports,warnings},visible(),matched[0],context,order);
      show(output);
    } catch(err){if(serial===generation)state.append(notice('error',mask(errorMessage(err))));}
  },'primary');
  const form=h('section',{class:'panel daily-conversion-panel'},h('h3',{text:'구역 일보 통합 변환'}),
    h('div',{class:'filters'},field('지역',region),field('입력 방식',mode),field('보고 연도',year)),combined,separate,settings.panel,h('div',{class:'actions'},preview));
  form.addEventListener('input',invalidate);
  mode.addEventListener('change',sync);
  region.addEventListener('change',()=>{districtFields();sync();});

  function show(out){
    const sourceRevision=generation;
    const request={region:region.value,time:false,data:{date:out.date,rows:out.rows,summary:out.summary,activityDistricts:out.activityDistricts}};
    const sheetCount=type=>out.rows.filter(r=>r.sheet===type).length;
    const summary=h('section',{class:'panel'},h('h3',{text:'정리본 미리보기'}),
      h('p',{text:`${out.date} · 활동자 ${out.activeCount}명 · 명부 ${sheetCount('활동자')}명 · 찾기 ${sheetCount('찾기')}건 · 업데이트 ${sheetCount('업데이트')}건`}));
    for(const sheet of ['활동자','찾기','업데이트']){
      const items=out.rows.filter(r=>r.sheet===sheet);
      const columns=sheet==='활동자'?['구역','반','이름','활동여부']:['단계','대상자','인도자','찾B','탈락','탈락사유'];
      summary.append(h('details',{},h('summary',{text:sheet+' '+items.length+'건'}),
        table(columns.map(key=>({label:key,render:r=>mask(r.values[key])})),items.slice(0,200))));
    }
    if(out.warnings.length)summary.append(h('details',{},h('summary',{text:'확인할 항목 '+out.warnings.length+'건'}),h('ul',{},out.warnings.slice(0,150).map(s=>h('li',{text:mask(s)})))));
    result.append(summary);
    const buttons=h('div',{class:'actions'});
    async function handle(fn){clear(state);try{await fn();}catch(e){state.append(notice('error',mask(errorMessage(e))));}}
    if(ctx.permissions.export){
      buttons.append(action('일보 정리본 엑셀 받기',()=>handle(()=>ctx.api.download(api+'/export/clean.xlsx','일보분석-'+out.date+'.xlsx',request)),'primary'));
      summary.append(cumulativeControls(ctx,'/export/cumulative.xlsx',()=>{
        const body=new FormData();
        body.append('report',new Blob([JSON.stringify(request)],{type:'application/json'}));
        return {body,date:out.date};
      },state));
    }
    if(ctx.permissions.write){
      const confirmPreview=action('자료 반영 미리보기',async()=>{
        if(confirmPreview.disabled || sourceRevision!==generation)return;
        confirmPreview.disabled=true;clear(staged);clear(state);
        try{
          const answer=await ctx.api.post(api+'/workbook/preview-text',request);
          if(sourceRevision===generation)review(ctx,staged,answer);
        }catch(err){
          if(sourceRevision===generation)state.append(notice('error',mask(errorMessage(err))));
        }finally{confirmPreview.disabled=false;}
      });
      buttons.append(confirmPreview);
    }
    summary.append(buttons);
  }
  const importBox=h('section',{class:'panel'},h('h3',{text:'일보 정리본 가져오기'}));
  const area=select(regions,regions[0][0]),file=fileInput(),date=h('input',{type:'date',value:today()}),fallback=select([]);
  const stages=['활동자','찾기','업데이트'].map(sheet=>({sheet,input:h('input',{type:'checkbox',disabled:true})}));
  function districtOptions(){
    fallback.replaceChildren(...select([['','파일의 구역 사용'],...districts.filter(d=>d.regionCode===area.value).map(d=>[d.districtName,d.districtName])]).children);
    fallback.value='';
  }
  districtOptions();area.addEventListener('change',districtOptions);
  const checked=h('div'),errBox=h('div',{'aria-live':'polite'});
  let uploadRevision=0,inspected=null;
  file.addEventListener('change',async()=>{
    const selected=file.files[0],priorDate=date.value;
    inspected=null;clear(checked);clear(errBox);
    stages.forEach(({input})=>{input.checked=false;input.disabled=true;});
    if(!selected)return;
    try{
      if(selected.size>15*1024*1024)throw Error('15MB 이하의 일보 정리본을 선택하세요.');
      errBox.append(notice('info','정리본의 보고일과 시트를 확인하고 있습니다.'));
      const body=new FormData();body.append('file',selected);
      const info=await ctx.api.post(api+'/workbook/inspect',body);
      if(file.files[0]!==selected)return;
      clear(errBox);
      const year=(priorDate||today()).slice(0,4);
      if(date.value===priorDate && (info.date||info.monthDay))date.value=info.date||year+'-'+info.monthDay;
      if(!info.date)errBox.append(notice('info',info.monthDay?'활동자보고에서 월·일을 읽었습니다. 보고 연도를 확인하세요.':'보고일을 확인해 주세요.'));
      for(const {sheet,input} of stages){input.disabled=!info.sheets.includes(sheet);input.checked=!input.disabled;}
      inspected=selected;
    }catch(err){if(file.files[0]===selected)clear(errBox).append(notice('error',mask(errorMessage(err))));}
  });
  importBox.addEventListener('input',()=>{uploadRevision++;clear(checked);clear(errBox);});
  function uploadBody(key){
    if(!file.files[0])throw Error('일보 정리본 엑셀을 선택하세요.');
    if(file.files[0]!==inspected)throw Error('정리본의 보고일과 시트 확인을 마친 뒤 다시 시도하세요.');
    if(!date.value)throw Error('보고일을 입력하세요.');
    const sheets=stages.filter(x=>x.input.checked);
    if(!sheets.length)throw Error('가져올 시트를 선택하세요.');
    const body=new FormData();body.append(key,file.files[0]);body.append('date',date.value);body.append('region',area.value);body.append('district',fallback.value);
    sheets.forEach(x=>body.append('sheets',x.sheet));
    return body;
  }
  importBox.append(h('div',{class:'filters'},field('정리본 엑셀',file),field('보고일',date),field('지역',area),field('기본 구역',fallback)),
    h('div',{class:'actions'},stages.map(x=>h('label',{},x.input,' '+x.sheet))));
  if(ctx.permissions.write)importBox.append(action('파일 미리보기',async()=>{
      const serial=++uploadRevision;clear(checked);clear(errBox);
      try{
        const response=await ctx.api.post(api+'/workbook/preview',uploadBody('file'));
        if(serial===uploadRevision)review(ctx,checked,response);
      }catch(err){if(serial===uploadRevision)errBox.append(notice('error',mask(errorMessage(err))));}
    }));
  if(ctx.permissions.export)importBox.append(cumulativeControls(ctx,'/export/from-clean.xlsx',
    ()=>({body:uploadBody('clean'),date:date.value}),errBox));
  importBox.append(errBox,checked);
  ctx.container.append(form,state,result,staged);
  if(ctx.permissions.write||ctx.permissions.export)ctx.container.append(importBox);
  const activity=h('div');ctx.container.append(activity);
  await mountActivityWorkbooks(ctx,activity,districts);
}
