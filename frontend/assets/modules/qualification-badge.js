import {h} from '../js/ui.js';

const STYLES='/assets/css/qualification-badges.css';
const DECISIONS={O:['합자 O','pass','✓'],X:['비합 X','fail','×'],REVIEW:['검토 필요','review','?']};
const CHECKS={PASS:['충족','pass','✓'],FAIL:['미충족','fail','×'],UNKNOWN:['확인 필요','review','?']};
const ADVICE={PASS:['참고 · 확보 가능성','neutral','i'],FAIL:['참고 · 확보 어려움','neutral','i'],UNKNOWN:['참고 · 판단 유보','neutral','i']};

function tag(value,options,label,element='span',attributes={}){
  if(!document.querySelector(`link[href="${STYLES}"]`))document.head.append(h('link',{rel:'stylesheet',href:STYLES}));
  const [text,tone,symbol]=options[value]||['미판별','neutral','–'];
  return h(element,{class:'qualification-tag qualification-tag--'+tone,'aria-label':label+': '+text,...attributes},
    h('span',{class:'qualification-tag__symbol','aria-hidden':'true',text:symbol}),h('span',{text}));
}
export const qualificationBadge=decision=>tag(decision,DECISIONS,'합자 참고 판별');
export const qualificationButton=(decision,attributes)=>tag(decision,DECISIONS,'합자 참고 판별','button',{...attributes,type:'button'});
export const qualificationCheckBadge=verdict=>tag(verdict,CHECKS,'항목 판정');
export const qualificationAdviceBadge=verdict=>tag(verdict,ADVICE,'분야 참고 의견 · 최종 판정 미반영');
