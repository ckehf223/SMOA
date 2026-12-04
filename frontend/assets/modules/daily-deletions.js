import { badge, clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { action, editor } from './business-ui.js';

const BASE='/api/programs/dailyEvangelism/data';
const LABELS={ PENDING:'검토 대기', APPROVED:'승인·삭제 완료', REJECTED:'반려' };
const time=value=>value ? new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}) : '—';
const state=row=>badge(LABELS[row.status] || row.status,row.status==='PENDING'?'warn':row.status==='APPROVED'?'ok':'error');

export function submitDeletion(ctx,scope,target,refresh) {
  const reason=field('삭제 상신 사유',h('textarea',{name:'reason',class:'daily-deletion-reason',required:true,maxlength:500,rows:4}));
  reason.classList.add('target-editor-full');
  editor(ctx,'찾B 신규 삭제 상신',[
    h('div',{class:'target-editor-full'},h('p',{text:`${scope.date} · ${target.name} · 인도자 ${target.introducer || '미지정'}`}),
      notice('info','상신만으로 데이터가 삭제되지 않습니다. 최종 관리자 admin이 검토·승인한 뒤 전도일보·대상자·콜링시트에서 제거하며 여백 신청서 원본은 보관합니다.')),
    reason,
  ],({reason})=>ctx.api.post(`${BASE}/targets/${encodeURIComponent(target.personId)}/deletion-requests`,{...scope,reason}),refresh,
  {submitText:'삭제 상신',framed:true});
}

export async function openDeletion(ctx,id,refresh) {
  try {
    const detail=await ctx.api.get(`${BASE}/deletion-requests/${encodeURIComponent(id)}`);
    const r=detail.request;
    const note=h('textarea',{name:'note',rows:3,maxlength:500,'aria-label':'검토 의견 또는 반려 사유',style:'resize:none'});
    const feedback=h('div',{role:'alert'});
    const buttons=[];
    let busy=false;
    const dialog=h('dialog',{class:'panel daily-deletion-dialog','aria-labelledby':'deletion-review-title',
      onclose:()=>dialog.remove(),oncancel:e=>{if(busy)e.preventDefault();}},
      h('h3',{id:'deletion-review-title',text:'찾B 신규 삭제 상신 상세'}),
      h('dl',{class:'daily-deletion-detail'},[
        ['대상자',r.name],['일보 일자',r.date],['구역',r.districtName],['인도자',r.introducer || '—'],
        ['상신자',r.requesterName],['상신 시각',time(r.requestedAt)],['상신 사유',r.reason],
        ['상태',LABELS[r.status]],['처리자',r.reviewerName || '—'],['처리 시각',time(r.reviewedAt)],['검토 의견',r.reviewNote || '—'],
      ].flatMap(([title,value])=>[h('dt',{text:title}),h('dd',{text:value})])),
      notice(detail.canApprove?'warn':'info',detail.message),
      h('p',{class:'muted',text:`대상자 ${detail.impact.people || 0}건 · 콜링시트 ${detail.impact.callingSheets || 0}건 · 연결 콜링 ${detail.impact.calls || 0}건 · 전도일보 신규 이력 ${detail.impact.newFindings || 0}건`}),
      detail.canReview?field('검토 의견 / 반려 사유',note):null,feedback);
    async function review(decision) {
      if(busy)return;
      if(decision==='REJECT'&&!note.value.trim()) {feedback.replaceChildren(notice('error','반려 사유를 입력해 주세요.'));note.focus();return;}
      if(!confirmAction(decision==='APPROVE'?`${r.name}의 찾B 신규 등록과 대상자·콜링시트·연결 콜링 기록을 삭제할까요? 여백 신청서 원본은 보관됩니다.`:'이 삭제 상신을 반려할까요?'))return;
      busy=true;buttons.forEach(b=>b.disabled=true);dialog.setAttribute('aria-busy','true');
      try {
        await ctx.api.post(`${BASE}/deletion-requests/${encodeURIComponent(id)}/review`,{decision,note:note.value.trim()});
        dialog.close();ctx.toast(decision==='APPROVE'?'승인하여 삭제했습니다. 여백 신청서 원본은 보관됩니다.':'삭제 상신을 반려했습니다.','ok');
        await refresh();
      }catch(error){feedback.replaceChildren(notice('error',errorMessage(error)));}
      finally{busy=false;buttons.forEach(b=>b.disabled=false);dialog.removeAttribute('aria-busy');}
    }
    const close=action('닫기',()=>dialog.close());buttons.push(close);
    if(detail.canReview){
      buttons.push(action('반려',()=>review('REJECT')));
      const approve=action('승인 후 삭제',()=>review('APPROVE'),'danger');approve.disabled=!detail.canApprove;buttons.push(approve);
    }
    dialog.append(h('div',{class:'actions daily-deletion-actions'},buttons));ctx.container.append(dialog);dialog.showModal();close.focus();
  }catch(error){ctx.toast(errorMessage(error),'error');}
}

export function deletionList(ctx,rows,refresh) {
  const filter=select([['PENDING','검토 대기'],['ALL','전체 처리 이력'],['APPROVED','승인·삭제 완료'],['REJECTED','반려']], 'PENDING',{'aria-label':'삭제 상신 상태'});
  const results=h('div'),count=h('span',{class:'muted',role:'status'});
  function render(){const shown=rows.filter(r=>filter.value==='ALL'||r.status===filter.value);count.textContent=`${shown.length}건`;
    const grid=table([
      {label:'일보 일자',key:'date'},{label:'구역',key:'districtName'},{label:'대상자',key:'name'},
      {label:'인도자',key:'introducer'},{label:'상신 사유',key:'reason'},{label:'상신자',key:'requesterName'},
      {label:'상신 시각',render:r=>time(r.requestedAt)},{label:'상태',render:state},
      {label:'관리',render:r=>action('상세·검토',()=>openDeletion(ctx,r.id,refresh),'small')},
    ],shown,'해당 상태의 삭제 상신이 없습니다.');
    const cards=h('ul',{class:'daily-deletion-cards','aria-label':'삭제 상신 목록'},shown.map(r=>h('li',{},
      h('div',{class:'daily-deletion-card-title'},h('strong',{text:r.name}),state(r)),
      h('p',{class:'muted',text:`${r.date} · ${r.districtName}`}),
      h('p',{class:'muted',text:`인도자 ${r.introducer || '미지정'}`}),
      h('p',{text:r.reason}),
      h('p',{class:'muted',text:`상신 ${r.requesterName} · ${time(r.requestedAt)}`}),
      action('상세·검토',()=>openDeletion(ctx,r.id,refresh),'small'))));
    clear(results).append(h('div',{class:'daily-deletion-desktop'},grid),
      shown.length?cards:h('div',{class:'daily-deletion-mobile-empty'},notice('info','해당 상태의 삭제 상신이 없습니다.')));
  }
  filter.addEventListener('change',render);render();
  return h('section',{class:'panel daily-deletion-panel'},
    h('div',{class:'daily-report-heading'},h('h3',{text:'찾B 신규 삭제 상신'}),count),
    notice('info','조회 권한이 있는 모든 구역의 삭제 상신을 표시합니다. 최종 관리자 admin만 승인·반려할 수 있습니다.'),
    field('처리 상태',filter),results);
}
