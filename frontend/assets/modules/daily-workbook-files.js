import { clear, field, h } from '../js/ui.js';
import { action } from './business-ui.js';

export function cumulativeSelection(onChange, fresh = false) {
  const defaultFresh = fresh;
  const base = h('input', {type:'file', accept:'.xlsx', hidden:true, 'aria-label':'기존 누적 엑셀'});
  const password = h('input', {type:'password', autocomplete:'off', maxlength:255, disabled:true});
  const status = h('span', {class:'muted', role:'status'});
  const choose = action('누적 엑셀 선택', () => base.click());
  const create = action('새 누적 엑셀', () => { base.value = ''; fresh = true; refresh(); });
  const reset = action('선택 해제', () => { base.value = ''; fresh = defaultFresh; refresh(); });
  function refresh(notify = true) {
    password.value = '';
    password.disabled = !base.files.length;
    status.textContent = base.files[0]?.name || (fresh ? '새 누적 엑셀' : '일반 일보 변환');
    reset.hidden = !base.files.length && (!fresh || defaultFresh);
    create.setAttribute('aria-pressed', String(fresh));
    if (notify) onChange();
  }
  base.addEventListener('change', () => { fresh = false; refresh(); });
  password.addEventListener('input', onChange);
  refresh(false);
  return {
    panel:h('div', {class:'daily-wb-note daily-wb-stack daily-wb-cumulative'},
      h('div', {}, h('strong', {text:'누적 엑셀'}),
        h('p', {text:'기존 보고용 엑셀을 선택하면 활동수, 찾기DB, 교사DB에 일보를 반영한 누적본과 일보 정리본을 각각 저장합니다. 다음 일보를 반영할 때는 저장된 누적본을 선택하세요.'}),
        h('p', {text:'구역·인도자·대상자명으로 진행 중인 기록을 찾습니다. 최초 만픽 등록은 행의 날짜를 찾B일과 만픽일에 함께 기록합니다. 교사DB에 새 행을 추가할 때는 합B부터 보고된 단계까지 보고일로 입력합니다.'})),
      h('div', {class:'daily-wb-row'}, h('div', {class:'daily-wb-row'}, choose, create, reset, base), field('엑셀 열기 비밀번호 (선택)', password)), status),
    reset() { base.value = ''; fresh = defaultFresh; refresh(false); },
    paired:() => Boolean(base.files.length || fresh),
    attach(body) {
      if (base.files.length) { body.append('file', base.files[0]); body.append('password', password.value); }
      return body;
    },
  };
}

export function downloadPair(ctx, host) {
  const urls = [];
  function discard() {
    urls.splice(0).forEach(url => URL.revokeObjectURL(url));
    clear(host);
  }
  window.addEventListener('smoa:navigation', discard, {once:true});
  return {
    discard,
    async save(route, body, date, current) {
      const parts = await ctx.api.files('/api/programs/daily/export/' + route + '.xlsx?pair=true', body);
      if (!current()) return;
      const files = [['clean', '일보분석-' + date + '.xlsx'], ['cumulative', '누적-' + date + '.xlsx']];
      if (!files.every(([key]) => parts.get(key) instanceof Blob && parts.get(key).size)) {
        throw Error('두 엑셀 파일을 받지 못했습니다. 다시 저장해 주세요.');
      }
      discard();
      const links = files.map(([key, name]) => {
        const url = URL.createObjectURL(parts.get(key));
        urls.push(url);
        return h('a', {class:'btn', href:url, download:name, text:name});
      });
      host.append(h('div', {class:'daily-wb-note daily-wb-stack'},
        h('strong', {text:'일보·누적 엑셀 다운로드'}),
        h('p', {text:'다운로드가 차단된 파일은 아래 파일명을 눌러 받으세요.'}),
        h('div', {class:'daily-wb-row'}, links)));
      links.forEach(link => link.click());
    },
  };
}
