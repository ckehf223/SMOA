import { errorMessage, h } from '../js/ui.js';
import { notionEditableFields } from './calling-notion-editors.js';
import { showCallingPopover } from './calling-popover.js';

const button=(text,onclick,cls='btn small')=>h('button',{type:'button',text,onclick,class:cls});
const labels=new Map(notionEditableFields);
const callText=value=>value?.action==='reset'?'초기화':
  [value?.caller,value?.date,value?.time,value?.result,value?.notes].filter(Boolean).join(' · ');

export function createSaveStatus({root,queue,opts,rounds,districtName,reload,onResolved}) {
  const roundName=code=>rounds.find(round=>round.code===code)?.label||code+'차';
  function comparison({draft,problem}) {
    const latest=problem.latest, edits=[];
    for(const [key,value] of Object.entries(draft.fields)) {
      if(key==='regionCode')continue;
      if(key==='districtCode')edits.push(['구역',districtName(draft.fields),latest&&districtName(latest)]);
      else if(key==='assignedUserId')edits.push(['콜링 담당',opts.accounts?.find(a=>a.id===value)?.name,latest?.assignedUserName]);
      else if(key==='notesAppend')edits.push(['특이사항 추가',value,latest?.notes]);
      else edits.push([labels.get(key)||key,value,latest?.[key]]);
    }
    for(const [code,value] of draft.rounds)edits.push([roundName(code)+' 담당',value.callerName,
      latest?.rounds?.find(r=>r.code===code)?.callerName]);
    for(const [code,value] of draft.attempts) {
      const currentCaller=latest?.rounds?.find(r=>r.code===code)?.callerName;
      if(latest && !draft.rounds.has(code))edits.push([roundName(code)+' 담당',value.caller,currentCaller]);
      edits.push([roundName(code)+' 결과',callText(value),callText(latest?.roundResults?.[code])]);
    }
    return edits.map(([label,mine,server])=>h('section',{},h('strong',{text:label}),
      h('p',{text:'내 입력 · '+(mine||'비어 있음')}),latest?h('p',{text:'현재 값 · '+(server||'비어 있음')}):null));
  }
  function review(trigger) {
    const dialog=h('dialog',{class:'notion-popup notion-save-review','aria-label':'자동저장 확인'});
    const close=()=>dialog.close();
    const act=fn=>()=>{close();fn();};
    const problems=queue.blocked();
    if(!problems.length)return;
    const rows=problems.map(s=>{
      const {problem,draft}=s;
      const conflict=problem.kind==='conflict';
      const uncertain=problem.kind==='uncertain';
      const sensitive=draft.attempts.size || draft.rounds.size || 'callResult' in draft.fields || 'assignedUserId' in draft.fields;
      const message=conflict ? '다른 변경이 확인되어 저장을 멈췄습니다.'+(sensitive?' 현재 값을 확인한 뒤 담당과 결과를 다시 입력하세요.':'')
        :uncertain?'응답을 받지 못했습니다. 같은 요청으로 다시 확인해도 중복으로 기록되지 않습니다.':errorMessage(problem.error);
      return h('article',{},h('h3',{text:s.row.targetName}),h('p',{text:message}),comparison(s),
        h('div',{class:'notion-cell-footer'},
          conflict&&!sensitive?button('내 입력 반영',act(()=>queue.resolve(s,true))):null,
          !conflict?button('다시 시도',act(()=>queue.retry(s)),'btn small primary'):null,
          button(conflict?'현재 값 사용':'입력 버리기',()=>{
            if(window.confirm(uncertain?'서버에 이미 반영됐을 수 있습니다. 대기 중인 입력을 버리고 다시 조회할까요?':'이 행의 미저장 입력을 버릴까요?')) {
              close();queue.resolve(s,false);onResolved(s.row);
              if(uncertain)reload();
            }
          })));
    });
    dialog.append(h('div',{class:'notion-cell-footer'},h('strong',{text:'자동저장 확인'}),button('닫기',close)),...rows);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    root.append(dialog);
    showCallingPopover(dialog,trigger);
  }
  function paint(node) {
    const n=queue.blocked().length;
    const status=node.firstElementChild, action=node.lastElementChild;
    const text=n?'확인 필요 '+n+'건':queue.pending?(queue.sending?'저장 중…':'입력 중…'):'모두 저장됨';
    if(status.textContent!==text)status.textContent=text;
    action.hidden=!n;
    node.classList.toggle('notion-warning',!!n);
  }
  function create() {
    const node=h('span',{class:'notion-autosave'},h('span',{role:'status'}),button('확인',e=>review(e.currentTarget)));
    paint(node);
    return node;
  }
  return {create,update:()=>root.querySelectorAll('.notion-autosave').forEach(paint)};
}
