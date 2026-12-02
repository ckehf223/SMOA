import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { action } from './business-ui.js';
import { describeLayouts, parseLayout } from '/assets/daily/daily-area-slash-layouts.js';
import { parseActivityOrder } from '/assets/daily/daily-area-collect.js';

const url = '/api/programs/daily/workbook/settings';

function section(title, ...children) {
  return h('details', {class:'daily-wb-note daily-wb-settings'}, h('summary', {text:title}),
    h('div', {class:'daily-wb-stack'}, ...children));
}

function rosterSettings(ctx, invalidate, textFile) {
  const body = h('div', {class:'daily-wb-stack'});
  const panel = section('활동자 제외·이름 통합', body);
  const permit = ctx.me?.permissions?.regionalActivity;
  if (ctx.me?.dataScope?.type !== 'ALL' || !permit?.access || !permit.read) {
    body.append(h('p', {text:'전체 구역의 지역활동기록 조회 권한이 필요합니다.'}));
    return panel;
  }
  const endpoint = '/api/programs/regionalActivity/data/roster-rules';
  let loaded = false, pending = false;
  panel.addEventListener('toggle', async () => {
    if (!panel.open || loaded || pending) return;
    pending = true;
    try {
      let saved = await ctx.api.get(endpoint);
      const status = h('span', {class:'muted', role:'status'});
      const list = [
        ['excludedText', '제외 목록', '구역|이름'],
        ['aliasesText', '이름 통합 목록', '구역|이전 이름|현재 이름'],
      ].map(([key,label,format]) => {
        const input = h('textarea', {rows:4, maxlength:20000, spellcheck:'false', readonly:!saved.writable, value:saved[key] || ''});
        input.addEventListener('input', update);
        return {key, input, panel:h('div', {}, field(label,input,'한 줄에 '+format+' 형식으로 붙여넣으세요.'),
          saved.writable ? field(label+' 파일 불러오기',textFile(input,update,status)) : null)};
      });
      const save = action('활동자 설정 저장', async () => {
        if (save.disabled) return;
        save.disabled = true;
        try {
          saved = await ctx.api.put(endpoint, {revision:saved.revision, ...Object.fromEntries(list.map(({key,input})=>[key,input.value]))});
          list.forEach(({key,input}) => {input.value=saved[key] || '';});
          invalidate(); update();
        } catch (err) {save.disabled=false; clear(status).append(notice('error',errorMessage(err)));}
      }, 'primary');
      function update() {
        const dirty = list.some(({key,input}) => input.value !== (saved[key] || ''));
        save.disabled = !saved.writable || !dirty;
        const counts=list.map(({key}) => String(saved[key] || '').split(/\r?\n/).filter(s=>s.trim()).length);
        status.textContent = dirty ? '활동자 설정 저장을 누르면 반영됩니다.' : counts.some(Boolean) ?
          '제외 '+counts[0]+'명 · 이름 통합 '+counts[1]+'건 저장됨' : '저장된 제외·이름 통합 규칙이 없습니다.';
      }
      update(); loaded = true;
      clear(body).append(h('p', {text:'현재 자료실의 일보 변환과 지역활동기록에 적용됩니다. 규칙을 지우려면 해당 줄을 제거한 뒤 저장하세요.'}),
        h('div', {class:'daily-wb-fields'}, list.map(row=>row.panel)), h('div', {class:'daily-wb-row'}, saved.writable ? save : null, status));
    } catch (err) {clear(body).append(notice('error',errorMessage(err)));}
    finally {pending=false;}
  });
  return panel;
}

export async function conversionSettings(ctx, invalidate, textFile) {
  let saved = await ctx.api.get(url);
  const orderText = () => saved.order.map(o => [o.part,o.district,o.className].some(Boolean) ?
    [o.part,o.district,o.className,o.name].join('\t') : o.name).join('\n');
  const order = h('textarea', {rows:6, maxlength:500000, spellcheck:'false', readonly:!saved.writable, value:orderText()});
  const stage = select(describeLayouts(saved.layouts).stages, '찾B');
  const format = h('textarea', {rows:3, maxlength:600, spellcheck:'false', readonly:!saved.writable});
  const currentFormat = h('code');
  const orderStatus=h('span', {class:'muted', role:'status'}), formatStatus=h('span', {class:'muted', role:'status'});
  const drafts=new Map();
  let busy=false;
  async function save(update, status, onSaved) {
    if (busy) return;
    busy=true; refresh();
    try {
      saved=await ctx.api.put(url, {layouts:saved.layouts,order:saved.order,revision:saved.revision,...update()});
      onSaved(); invalidate();
    } catch(err) {
      busy=false; refresh(); clear(status).append(notice('error', errorMessage(err))); return;
    } finally {busy=false;}
    refresh();
  }
  const saveOrder=action('순서 저장', ()=>save(()=>({order:parseActivityOrder(order.value)}),orderStatus,()=>{order.value=orderText();}),'primary');
  const resetOrder=action('기본 순서', ()=>save(()=>({order:[]}),orderStatus,()=>{order.value=orderText();}));
  function changeFormat(reset) {
    const key=stage.value;
    return save(()=>{
      const layouts={...saved.layouts};
      if (reset) delete layouts[key]; else layouts[key]=parseLayout(format.value);
      return {layouts};
    },formatStatus,()=>drafts.delete(key));
  }
  const saveFormat=action('형식 저장',()=>changeFormat(false),'primary');
  const resetFormat=action('기본 형식 복원',()=>changeFormat(true));
  function refresh() {
    const info=describeLayouts(saved.layouts);
    const base=info.layouts[stage.value] || info.defaults[stage.value];
    currentFormat.textContent=base;
    const draft=drafts.get(stage.value) ?? base;
    if (format.value!==draft) format.value=draft;
    stage.disabled=busy;
    saveOrder.disabled=busy || !saved.writable || order.value===orderText();
    resetOrder.disabled=busy || !saved.writable || !order.value;
    saveFormat.disabled=busy || !saved.writable || draft===base || !draft.trim();
    resetFormat.disabled=busy || !saved.writable || (!info.layouts[stage.value] && draft===base);
    orderStatus.textContent=order.value!==orderText()?'순서 저장을 누르면 반영됩니다.':saved.order.length?saved.order.length+'명 저장됨':'기본 순서 사용 중';
    formatStatus.textContent=draft!==base?'형식 저장을 누르면 적용됩니다.':info.layouts[stage.value]?'사용자 지정 형식 적용 중':'기본 형식 적용 중';
  }
  order.addEventListener('input',refresh);
  format.addEventListener('input',()=>{drafts.set(stage.value,format.value);refresh();});
  stage.addEventListener('change',refresh); refresh();
  const ordering=ctx.me?.dataScope?.type==='ALL' || saved.writable ?
    section('활동자 순서',field('순서 목록',order,'부, 구역, 반, 이름이 있는 표를 원하는 순서대로 붙여넣으세요. 목록에 없는 활동자는 활동자 시트의 끝에 추가됩니다.'),
      saved.writable ? field('순서 텍스트 파일 불러오기',textFile(order,refresh,orderStatus)) : null,
      h('div',{class:'daily-wb-row'},saved.writable ? [saveOrder,resetOrder] : null,orderStatus)) :
    section('활동자 순서',h('p',{text:'전체 명부 조회 권한이 필요합니다. 저장된 순서는 변환할 때 적용됩니다.'}));
  const layouts=section('단계별 / 입력 형식',
    h('p',{text:'일보에 적는 순서대로 항목을 /로 구분하세요. 날짜와 대상자명은 필수입니다. 구분 항목을 넣으면 각 행의 신규·유지·탈락을 읽습니다. 빈 값은 구분자 사이를 비워 두세요. 노방 외 행의 찾기장소와 찾기시간에는 -를 쓸 수 있습니다.'}),
    field('단계',stage),h('dl',{},h('dt',{text:'현재 적용 형식'}),h('dd',{},currentFormat)),
    field('입력 형식',format,'사용할 수 있는 항목 '+describeLayouts(saved.layouts).fields.join(' · ')),
    h('div',{class:'daily-wb-row'},saved.writable ? [saveFormat,resetFormat] : null, formatStatus));
  return {panel:[ordering,rosterSettings(ctx,invalidate,textFile),layouts],layouts:()=>saved.layouts,order:async(region,date)=>{
    if (!saved.hasOrder || saved.order.length) return saved.order;
    return ctx.api.get(url+'/order?'+new URLSearchParams({region,date}));
  }};
}
