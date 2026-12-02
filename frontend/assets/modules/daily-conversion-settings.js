import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { action } from './business-ui.js';
import { describeLayouts, parseLayout } from '/assets/daily/daily-area-slash-layouts.js';
import { parseActivityOrder } from '/assets/daily/daily-area-collect.js';
import { ruleEditor } from './regional-activity.js';

const url='/api/programs/daily/workbook/settings';

export async function conversionSettings(ctx, invalidate, textFile) {
  let saved=await ctx.api.get(url);
  const panel=h('div'), status=h('div',{'aria-live':'polite'});
  const stage=select(describeLayouts(saved.layouts).stages,'찾B');
  const format=h('textarea',{rows:2,maxlength:600,spellcheck:false,readonly:!saved.writable});
  const order=h('textarea',{rows:4,maxlength:500000,spellcheck:false,readonly:!saved.writable});
  const layouts=h('details',{},h('summary',{text:'단계별 / 입력 형식'}));
  const ordering=h('details',{},h('summary',{text:'활동자 순서'}));
  function showFormat(){
    const {defaults,layouts}=describeLayouts(saved.layouts);
    format.value=layouts[stage.value]??defaults[stage.value];
  }
  function showOrder() {
    order.value=saved.order.map(o=>[o.part,o.district,o.className].some(Boolean)?[o.part,o.district,o.className,o.name].join('\t'):o.name).join('\n');
  }
  let busy=false;
  async function save(update,message){
    if(busy) return;
    busy=true;
    try{
      saved=await ctx.api.put(url,{layouts:saved.layouts,order:saved.order,revision:saved.revision,...update()});
      invalidate();clear(status).append(notice('success',message));
      showOrder();showFormat();
    }catch(err){clear(status).append(notice('error',errorMessage(err)));}
    finally{busy=false;}
  }
  stage.addEventListener('change',showFormat);
  showFormat();showOrder();
  layouts.append(field('단계',stage),field('입력 형식',format,'날짜와 대상자명은 필수입니다. 일보에 적힌 순서대로 각 항목을 /로 구분하세요.'),
    h('p',{class:'muted',text:describeLayouts(saved.layouts).fields.join(' · ')}));
  if(saved.writable){
    layouts.append(h('div',{class:'actions'},
      action('형식 저장',()=>save(()=>({layouts:{...saved.layouts,[stage.value]:parseLayout(format.value)}}),'입력 형식을 저장했습니다.')),
      action('기본 형식 복원',()=>save(()=>{const next={...saved.layouts};delete next[stage.value];return {layouts:next};},'기본 형식을 복원했습니다.'))));
  }
  panel.append(layouts);
  if(ctx.me?.dataScope?.type==='ALL' || saved.writable){
    ordering.append(field('순서 목록',order,'부·구역·반·이름 표 또는 이름 목록을 한 줄에 한 명씩 입력하세요. 목록 밖의 활동자는 끝에 표시합니다.'));
    if(saved.writable) ordering.append(field('순서 텍스트 파일',textFile(order,()=>clear(status),status)),
      h('div',{class:'actions'},
        action('순서 저장',()=>save(()=>({order:parseActivityOrder(order.value)}),'활동자 순서를 저장했습니다.')),
        action('기본 순서 복원',()=>save(()=>({order:[]}),'명부의 기본 순서를 복원했습니다.'))));
    panel.append(ordering);
    const permission=ctx.me?.permissions?.regionalActivity;
    if(permission?.access && permission.read) panel.append(action('활동자 제외·이름 통합',()=>ruleEditor(ctx,invalidate)));
  }
  panel.append(status);
  return {panel,layouts:()=>saved.layouts,order:async(region,date)=>{
    if(!saved.hasOrder || saved.order.length) return saved.order;
    return ctx.api.get(url+'/order?'+new URLSearchParams({region,date}));
  }};
}
