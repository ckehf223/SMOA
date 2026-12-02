import { clear, errorMessage, h, notice, table } from '../js/ui.js';
import { action } from './business-ui.js';

export function review(ctx, panel, preview) {
  clear(panel);
  const result = preview.result;
  panel.append(h('section', { class:'panel' },
    h('h3', {text:'저장 미리보기'}),
    h('p', {text:`전체 ${result.total}건 · 반영 ${result.changes}건 · 동일 ${result.skipped}건 · 확인 필요 ${result.warnings||0}건 · 입력 오류 ${result.errors}건`}),
    table([{key:'sheet',label:'시트'},{key:'row',label:'행'},{key:'district',label:'구역'},
      {key:'name',label:'이름'},{key:'action',label:'처리'},
      ...(result.rows.some(row=>row.dropReason)?[{key:'dropReason',label:'탈락사유'}]:[]),
      {key:'detail',label:'확인 사항'}],result.rows),
    result.total>result.rows.length ? h('p',{class:'muted',text:`앞 ${result.rows.length}행 표시`}) : null));
  if (!preview.token) return;
  const save=action(`${result.changes}건 반영`,async()=>{
    save.disabled=true;
    try {
      const applied=await ctx.api.post('/api/programs/daily/workbook/apply',{token:preview.token});
      clear(panel).append(notice('success',`${applied.changes}건을 저장했습니다. 동일 ${applied.skipped}건과 확인 필요 ${applied.warnings||0}건은 건너뛰었습니다.`));
    } catch(err) {
      if(err.status!==409)save.disabled=false;
      panel.append(notice('error',errorMessage(err)));
    }
  },'primary');
  panel.append(h('div',{class:'actions'},save));
}
