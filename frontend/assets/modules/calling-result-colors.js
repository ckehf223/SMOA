import { clear, errorMessage, h } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { notionColor } from './calling-notion-views.js';
import { showCallingPopover } from './calling-popover.js';

const palette = new Map([
  ['gray','회색'], ['brown','갈색'], ['orange','주황색'], ['yellow','노란색'], ['green','초록색'],
  ['blue','파란색'], ['purple','보라색'], ['pink','분홍색'], ['red','빨간색'],
]);
const clean = colors => new Map(Object.entries(colors || {}).filter(([, color]) => palette.has(color)));

// 결과 태그만 갱신한다. 다른 속성이나 미저장 입력은 건드리지 않는다.
export function createResultColors({ api, base, colors, options, root, host = root, signal }) {
  let values = clean(colors), version = 0;
  const key = value => value === '만남픽스' && !options.includes(value) && options.includes('만픽') ? '만픽' : value;
  const colorOf = value => values.get(key(value)) || notionColor(value);
  const tag = value => value ? h('span', { class:'calling-notion-tag ' + colorOf(value),
    'data-call-result-tag':value, text:value, title:value }) : null;
  function accept(next) {
    version++;
    values = clean(next);
    for (const node of root?.querySelectorAll('[data-call-result-tag]') || []) {
      node.classList.remove(...palette.keys());
      node.classList.add(colorOf(node.dataset.callResultTag));
    }
  }
  async function refresh() {
    const requested = ++version;
    const response = await api.get(base, { signal });
    if (version === requested && response.resultColors) accept(response.resultColors);
  }
  if (signal) window.addEventListener('focus', () => {
    if (root.isConnected) refresh().catch(() => {});
  }, {signal});
  async function save(value, color, previous = values.get(value) || 'default') {
    if (!options.includes(value) || !(palette.has(color) || color === 'default')) throw Error('결과와 색상을 확인해 주세요.');
    try {
      const next = await api.put(base.replace(/result-options$/, 'result-colors'), {value,color,previous});
      accept(next);
    } catch (error) {
      if (error.status === 409) await refresh();
      throw error;
    }
  }
  function open(trigger, value) {
    let busy = false;
    const title = value ? value + ' 색상' : '콜링 결과 색상';
    const message = h('div', { role:'status', class:'calling-result-feedback' });
    const content = h('div', { class:'result-colors-content' + (value ? ' result-palette' : '') });
    const dismiss = h('button',{type:'button',class:'notion-action','aria-label':'닫기',
      onclick:()=>dialog.close()},icon('close'));
    const dialog = h('dialog', { class:'notion-popup result-colors', 'aria-label':title },
      h('div', {class:'notion-popup-head'}, h('strong',{text:title}),dismiss),
      h('p', {class:'muted',text:'같은 자료실의 모든 사용자에게 적용됩니다.'}), content, message);
    function draw() {
      clear(content);
      if (!value) {
        for (const option of options) content.append(h('button', {type:'button',class:'notion-action',
          'aria-label':option+' 색상 변경',onclick:event=>open(event.currentTarget,option)},tag(option),'⋯'));
        return;
      }
      const current = values.get(value) || 'default';
      for (const [color,label] of [...palette, ['default','기본색으로 복원']]) {
        const active = color === current;
        content.append(h('button',{type:'button',class:'notion-action','aria-pressed':String(active),
          onclick:async()=>{
            if (busy) return;
            busy = content.inert = dismiss.disabled = true;
            message.textContent='저장 중…';
            try {
              await save(value,color,current);
              dialog.close();
            } catch (error) {
              message.textContent=errorMessage(error);
              draw();
            } finally { busy = content.inert = dismiss.disabled = false; }
          }}, h('span',{class:'calling-notion-tag '+(color==='default'?notionColor(value):color),text:label}),
          active && icon('check')));
      }
    }
    draw();
    dialog.addEventListener('click',event=>{
      if (event.target!==dialog || busy) return;
      const b=dialog.getBoundingClientRect();
      if (event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom) dialog.close();
    });
    dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if(trigger.isConnected) trigger.focus({preventScroll:true});
    },{once:true});
    host.append(dialog);
    showCallingPopover(dialog,trigger,{preferSide:true});
  }
  function settingsButton() {
    return h('button',{type:'button',class:'btn small result-color-settings',text:'결과 색상',
      'aria-haspopup':'dialog',onclick:event=>{event.stopPropagation();open(event.currentTarget);}});
  }
  return {colorOf,tag,save,refresh,settingsButton,open};
}
