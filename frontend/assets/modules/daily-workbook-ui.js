import { clear, errorMessage, h, notice, table } from '../js/ui.js';
import { action } from './business-ui.js';

function rowTable(rows) {
  return table([{key:'sheet',label:'시트'},{key:'row',label:'행'},{key:'district',label:'구역'},
    {key:'name',label:'이름'},{key:'action',label:'처리'},
    ...(rows.some(row=>row.dropReason)?[{key:'dropReason',label:'탈락사유'}]:[]),{key:'detail',label:'확인 사항'}], rows);
}

export function review(ctx, panel, preview, options = {}) {
  clear(panel);
  const result=preview.result;
  const summary=h('p',{text:'전체 '+result.total+'건 · 반영 '+result.changes+'건 · 동일 '+result.skipped+'건 · 확인 필요 '+(result.warnings || 0)+'건 · 입력 오류 '+result.errors+'건'});
  if (options.date) {
    const counts=result.sheetCounts || result.rows.reduce((bySheet,row)=>{
      const group=bySheet[row.sheet] ||= {}; group[row.action]=(group[row.action] || 0)+1; return bySheet;
    },{});
    const outcomes=h('div',{class:'daily-wb-stack'}),buttons=[];
    const groups=Object.entries(counts).map(([sheet,actions])=>{
      const controls=h('div',{class:'daily-wb-row'});
      for (const [key,count] of Object.entries(actions)) {
        const button=action(key+' '+count+'건',()=>{
          buttons.forEach(b=>b.setAttribute('aria-pressed', String(b===button)));
          const rows=result.rows.filter(row=>row.sheet===sheet && row.action===key);
          let page=0;
          function show() {
            const perPage=20, n=Math.max(1,Math.ceil(rows.length/perPage));
            const before=action('이전',()=>{page--;show();}), after=action('다음',()=>{page++;show();});
            before.disabled=page===0;after.disabled=page+1>=n;
            const grid=rowTable(rows.slice(page*perPage,(page+1)*perPage));grid.dataset.tablePaging='external';
            outcomes.replaceChildren(h('h4',{text:sheet+' · '+key+' '+count+'건'}),grid);
            if (rows.length<count) outcomes.append(h('p',{class:'muted',text:'전체 미리보기 앞 '+result.rows.length+'행에 포함된 '+rows.length+'건을 표시합니다.'}));
            if(n>1)outcomes.append(h('div',{class:'daily-wb-row'},before,h('span',{text:(page+1)+' / '+n}),after));
          }
          show();
        },'small');
        button.setAttribute('aria-pressed','false'); controls.append(button); buttons.push(button);
      }
      return {sheet,controls};
    });
    panel.append(h('p',{class:'daily-wb-note',text:'보고일 '+options.date}),
      table([{label:'시트',key:'sheet'},{label:'반영 내역',render:r=>r.controls}],groups),summary,outcomes);
    for (const [key,label,total] of [['입력 오류','수정 후 미리보기할 항목',result.errors],['확인 필요','확인할 항목',result.warnings]]) {
      if(!total)continue;
      const items=result.rows.filter(row=>row.action===key);
      panel.append(h('details',{class:'daily-wb-note',open:true},h('summary',{text:label+' '+total+'건'}),
        items.length?rowTable(items):null,items.length<total?h('p',{text:'전체 미리보기 앞 '+result.rows.length+'행에 포함된 '+items.length+'건을 표시합니다.'}):null));
    }
  } else {
    panel.append(h('section',{class:'panel'},h('h3',{text:'저장 미리보기'}),summary,rowTable(result.rows),
      result.total>result.rows.length?h('p',{class:'muted',text:'앞 '+result.rows.length+'행 표시'}):null));
  }
  if (!preview.token) return;
  const save=options.applyButton || action(result.changes+'건 반영',null,'primary');
  save.disabled=false;
  save.onclick=async()=>{
    if(save.disabled) return;
    save.disabled=true;
    try {
      const applied=await ctx.api.post('/api/programs/daily/workbook/apply',{token:preview.token});
      if(options.current && !options.current())return;
      clear(panel).append(notice('success',applied.changes+'건을 저장했습니다. 동일 '+applied.skipped+'건과 확인 필요 '+(applied.warnings||0)+'건은 건너뛰었습니다.'));
    } catch(err) {
      if(options.current && !options.current())return;
      if(err.status!==409)save.disabled=false;
      panel.append(notice('error',errorMessage(err)));
    }
  };
  if (!options.applyButton) panel.append(h('div',{class:'actions'},save));
}
