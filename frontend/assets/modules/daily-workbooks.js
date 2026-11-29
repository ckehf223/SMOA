import { clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { action } from './business-ui.js';
import { review } from './daily-workbook-ui.js';
import { parse } from '/assets/daily/daily-area-report.js';
import { collect, activityHeaders } from '/assets/daily/daily-area-collect.js';
import { mountActivityWorkbooks } from './daily-activity-workbook.js';

const api='/api/programs/daily';
const fileInput=()=>h('input',{type:'file',accept:'.xlsx'});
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

function convert(parsed, districtList, area, context){
  const direct=context.members.filter(m=>!m.district);
  const root={id:area.regionCode,name:area.regionName,type:'지역',active:true,leaderId:direct.length===1?direct[0].id:''};
  const nodes=[root,...districtList.map(d=>({id:'D:'+d.districtCode,parentId:root.id,name:d.districtName,reportRegion:d.districtName,type:'구역',active:true}))];
  const members=context.members.map(m=>({id:m.id,code:m.id,name:m.name,className:m.className,
    unitId:m.district?'D:'+m.district:root.id,status:'active'}));
  const order=context.members.map(m=>({part:area.regionName,district:m.districtName,className:m.className,name:m.name}));
  const ws={organization:{nodes,members},people:context.people};
  const original=collect(ws,parsed,root.id,order,context.policy);
  const entries=[];
  function add(sheet,district,values){
    entries.push({sheet,line:entries.length+2,region:area.regionName,district,values:cells(values)});
  }
  for(const row of original.activityRows) {
    if(original.activityDistricts.has(row[1])) add('활동자',row[1],Object.fromEntries(activityHeaders.map((k,i)=>[k,row[i]])));
  }
  for(const row of original.findingRows)add('찾기',row['  구역'],row);
  for(const row of original.updateRows)add('업데이트',row['  구역'],row);
  return {date:original.date,rows:entries,warnings:original.warnings,summary:original.summary};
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
      const value=h('textarea',{rows:4,maxlength:200000,spellcheck:'false',placeholder:d.districtName+' 전도일보'});
      separate.append(h('div',{},field(d.districtName,value),field(d.districtName+' 원문 파일',textFile(value,invalidate,state))));perDistrict.set(d.districtName,value);
    }
  }
  const combined=h('div',{},raw,field('전체 원문 파일',textFile(raw,invalidate,state)));
  function sync(){separate.hidden=mode.value==='all';combined.hidden=mode.value!=='all';invalidate();}
  districtFields();sync();
  const preview=action('변환 미리보기',async()=>{
    invalidate();const serial=generation;
    try {
      const reports=[],warnings=[];
      function parsePart(text,expected=''){
        const source=expected&&!text.includes(expected)?`<${expected} 일일보고>\n${text}`:text;
        const parsed=parse(source,Number(year.value));
        if(expected&&parsed.reports.some(r=>match(r.district)!==match(expected)))throw Error('입력 칸과 원문의 구역이 다릅니다.');
        reports.push(...parsed.reports);warnings.push(...parsed.warnings);
      }
      if(mode.value==='all')parsePart(raw.value);
      else for(const [d,v] of perDistrict)if(v.value.trim())parsePart(v.value,d);
      if(!reports.length)throw Error(warnings[0]||'구역 제목과 보고일이 있는 원문을 입력하세요.');
      if(new Set(reports.map(r=>r.date)).size!==1)throw Error('한 번에 같은 보고일의 원문을 입력하세요.');
      const matched=reports.map(r=>{
        const found=visible().filter(d=>match(d.districtName)===match(r.district));
        if(found.length!==1)throw Error('선택한 지역의 구역명과 원문의 구역을 확인하세요.');
        r.district=found[0].districtName;
        return found[0];
      });
      const query=new URLSearchParams({region:region.value,date:reports[0].date,districts:matched.map(d=>d.districtCode).join(',')});
      const context=await ctx.api.get(api+'/workbook/context?'+query);
      if(serial!==generation)return;
      const output=convert({reports,warnings},visible(),matched[0],context);
      show(output);
    } catch(err){if(serial===generation)state.append(notice('error',mask(errorMessage(err))));}
  },'primary');
  const form=h('section',{class:'panel daily-conversion-panel'},h('h3',{text:'구역 일보 통합 변환'}),
    h('div',{class:'filters'},field('지역',region),field('입력 방식',mode),field('보고 연도',year)),combined,separate,h('div',{class:'actions'},preview));
  form.addEventListener('input',invalidate);
  mode.addEventListener('change',sync);
  region.addEventListener('change',()=>{districtFields();sync();});

  function show(out){
    const sourceRevision=generation;
    const request={region:region.value,time:false,data:{date:out.date,rows:out.rows,summary:out.summary}};
    const sheetCount=type=>out.rows.filter(r=>r.sheet===type).length;
    const summary=h('section',{class:'panel'},h('h3',{text:'정리본 미리보기'}),
      h('p',{text:`${out.date} · 활동자 ${sheetCount('활동자')}명 · 찾기 ${sheetCount('찾기')}건 · 업데이트 ${sheetCount('업데이트')}건`}));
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
      const file=fileInput(),password=h('input',{type:'password',autocomplete:'off',maxlength:256});
      const merge=action('누적 엑셀 받기',()=>handle(async()=>{
        if(!file.files[0])throw Error('누적할 기존 엑셀을 선택하세요.');
        const body=new FormData();body.append('file',file.files[0]);body.append('report',new Blob([JSON.stringify(request)],{type:'application/json'}));body.append('password',password.value);
        await ctx.api.download(api+'/export/cumulative.xlsx','누적-'+file.files[0].name.replace(/^누적-/,'').replace(/\.xlsx$/i,'')+'-'+out.date+'.xlsx',body);
      }));
      summary.append(h('div',{class:'filters'},field('기존 누적 엑셀',file),field('엑셀 열기 비밀번호',password),merge));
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
  const stages=['활동자','찾기','업데이트'].map(sheet=>({sheet,input:h('input',{type:'checkbox',checked:true})}));
  function districtOptions(){
    fallback.replaceChildren(...select([['','파일의 구역 사용'],...districts.filter(d=>d.regionCode===area.value).map(d=>[d.districtName,d.districtName])]).children);
    fallback.value='';
  }
  districtOptions();area.addEventListener('change',districtOptions);
  file.addEventListener('change',()=>{const capture=file.files[0]?.name.match(/일보분석-(\d{4}-\d{2}-\d{2})/);if(capture)date.value=capture[1];});
  const checked=h('div'),errBox=h('div',{'aria-live':'polite'});
  let uploadRevision=0;
  importBox.addEventListener('input',()=>{uploadRevision++;clear(checked);clear(errBox);});
  importBox.append(h('div',{class:'filters'},field('정리본 엑셀',file),field('보고일',date),field('지역',area),field('기본 구역',fallback)),
    h('div',{class:'actions'},stages.map(x=>h('label',{},x.input,' '+x.sheet))),action('파일 미리보기',async()=>{
      const serial=++uploadRevision;clear(checked);clear(errBox);
      try{
        if(!file.files[0])throw Error('일보 정리본 엑셀을 선택하세요.');
        const sheets=stages.filter(x=>x.input.checked);
        if(!sheets.length)throw Error('가져올 시트를 선택하세요.');
        const body=new FormData();body.append('file',file.files[0]);body.append('date',date.value);body.append('region',area.value);body.append('district',fallback.value);
        sheets.forEach(x=>body.append('sheets',x.sheet));
        const response=await ctx.api.post(api+'/workbook/preview',body);
        if(serial===uploadRevision)review(ctx,checked,response);
      }catch(err){if(serial===uploadRevision)errBox.append(notice('error',mask(errorMessage(err))));}
    }),errBox,checked);
  ctx.container.append(form,state,result,staged);
  if(ctx.permissions.write)ctx.container.append(importBox);
  const activity=h('div');ctx.container.append(activity);
  await mountActivityWorkbooks(ctx,activity,districts);
}
