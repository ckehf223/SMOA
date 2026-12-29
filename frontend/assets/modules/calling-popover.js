const activePopovers = new WeakMap();
const finite = (value,fallback=0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value,min,max) => Math.max(min,Math.min(value,Math.max(min,max)));
function viewportBounds(viewport,{margin=8,maxHeight=Infinity}={}) {
  const width=Math.max(0,finite(viewport.width)),height=Math.max(0,finite(viewport.height));
  const inset=Math.max(0,Math.min(finite(margin,8),width/2,height/2));
  const left=finite(viewport.left ?? viewport.offsetLeft)+inset,top=finite(viewport.top ?? viewport.offsetTop)+inset;
  const right=finite(viewport.left ?? viewport.offsetLeft)+width-inset,bottom=finite(viewport.top ?? viewport.offsetTop)+height-inset;
  return {left,top,right,bottom,maxWidth:Math.max(0,right-left),maxHeight:Math.max(0,Math.min(bottom-top,finite(maxHeight,Infinity)))};
}

/** Geometry only: coordinates use the layout viewport, including a visual viewport's offsets. */
export function positionCallingPopover(anchor,size,viewport,{align='start',margin=8,gap=6,preferSide=false,
  preferredPlacement,maxHeight:heightLimit=Infinity,minHeight=80}={}) {
  const {left,top,right,bottom,maxWidth,maxHeight:capHeight}=viewportBounds(viewport,{margin,maxHeight:heightLimit});
  const wantedWidth=Math.min(Math.max(0,finite(size.width)),maxWidth),wantedHeight=Math.min(Math.max(0,finite(size.height)),capHeight);
  const a={left:finite(anchor.left),top:finite(anchor.top),right:finite(anchor.right,finite(anchor.left)+finite(anchor.width)),
    bottom:finite(anchor.bottom,finite(anchor.top)+finite(anchor.height))};
  const distance=Math.max(0,finite(gap,6));
  const room={bottom:Math.max(0,bottom-a.bottom-distance),top:Math.max(0,a.top-distance-top),
    right:Math.max(0,right-a.right-distance),left:Math.max(0,a.left-distance-left)};
  const sides=['right','left'].filter(side=>room[side]>=wantedWidth);
  const side=sides.sort((a,b)=>room[b]-room[a])[0];
  const usable=Math.min(Math.max(0,finite(minHeight,80)),wantedHeight);
  let placement;
  if(['top','bottom'].includes(preferredPlacement)&&room[preferredPlacement]>=usable)placement=preferredPlacement;
  else if(['left','right'].includes(preferredPlacement)&&room[preferredPlacement]>=wantedWidth)placement=preferredPlacement;
  else if(preferSide&&side)placement=side;
  else if(room.bottom>=wantedHeight)placement='bottom';
  else if(room.top>=wantedHeight)placement='top';
  else if(side)placement=side;
  else placement=room.bottom>=room.top?'bottom':'top';
  let maxHeight=['left','right'].includes(placement)?capHeight:Math.min(capHeight,room[placement]);
  // If the trigger occupies nearly the whole visible viewport, a bounded overlay is the only usable fallback.
  const overlay=maxHeight<Math.min(usable,capHeight/2);
  if(overlay)maxHeight=capHeight;
  const renderedHeight=Math.min(wantedHeight,maxHeight);
  const horizontal=align==='end'?a.right-wantedWidth:align==='center'?(a.left+a.right-wantedWidth)/2:a.left;
  const x=placement==='right'?a.right+distance:placement==='left'?a.left-distance-wantedWidth:horizontal;
  const y=placement==='top'?a.top-distance-renderedHeight:placement==='bottom'?a.bottom+distance:a.top;
  return {left:clamp(x,left,right-wantedWidth),top:clamp(y,top,bottom-renderedHeight),
    width:wantedWidth,height:renderedHeight,maxWidth,maxHeight,placement,overlay};
}

/** Show a caller-owned native dialog beside its originating control and return its cleanup function. */
export function showCallingPopover(dialog,trigger,options={}) {
  activePopovers.get(dialog)?.();
  const win=dialog.ownerDocument?.defaultView || window;
  const visual=win.visualViewport;
  let stopped=false,frame=0,measure=true,last,anchorKey='',viewportKey='',manual,drag;
  const handle=options.draggable===false?null:dialog.querySelector?.('[data-popover-drag], .member-picker-head, .notion-popup-head, .calling-sheet-attempt-heading');
  const viewport=()=>({left:visual?.offsetLeft || 0,top:visual?.offsetTop || 0,
    width:visual?.width || win.innerWidth,height:visual?.height || win.innerHeight});
  const key=rect=>[rect.left,rect.top,rect.right,rect.bottom,rect.width,rect.height].join(':');
  const cleanup=()=>{
    if(stopped)return;
    stopped=true;win.cancelAnimationFrame(frame);observer?.disconnect();
    win.removeEventListener('resize',invalidate);win.removeEventListener('scroll',onScroll,true);
    win.removeEventListener('smoa:navigation',dismiss);
    visual?.removeEventListener('resize',invalidate);visual?.removeEventListener('scroll',invalidate);
    if(handle){
      stopDrag();handle.removeEventListener('pointerdown',startDrag);handle.removeEventListener('pointermove',moveDrag);
      handle.removeEventListener('touchmove',preventDragScroll);
      handle.removeEventListener('pointerup',stopDrag);handle.removeEventListener('pointercancel',stopDrag);
      handle.removeEventListener('lostpointercapture',stopDrag);handle.classList.remove('calling-popover-drag-handle');
    }
    dialog.removeEventListener('close',cleanup);activePopovers.delete(dialog);
  };
  const dismiss=()=>{if(dialog.open&&dialog.isConnected)dialog.close();cleanup();};
  const invalidate=()=>{measure=true;};
  const onScroll=event=>{if(!dialog.contains(event.target))invalidate();};
  const observer=win.ResizeObserver?new win.ResizeObserver(invalidate):null;
  function startDrag(event){
    if(event.button!==0||event.isPrimary===false||event.target.closest?.('button,a,input,select,textarea,[contenteditable="true"]'))return;
    const box=dialog.getBoundingClientRect();
    drag={pointerId:event.pointerId,x:event.clientX,y:event.clientY,left:box.left,top:box.top};
    manual={left:box.left,top:box.top};handle.setPointerCapture(event.pointerId);
    handle.classList.add('is-dragging');event.preventDefault();
  }
  function moveDrag(event){
    if(!drag||event.pointerId!==drag.pointerId)return;
    manual={left:drag.left+event.clientX-drag.x,top:drag.top+event.clientY-drag.y};
    measure=true;update();event.preventDefault();
  }
  // 제목을 빠르게 끌 때 브라우저의 관성 스크롤이 다음 탭을 가로채지 않게 한다.
  function preventDragScroll(event){
    if(drag&&event.cancelable)event.preventDefault();
  }
  function stopDrag(){
    if(!drag)return;const pointerId=drag.pointerId;drag=null;
    if(handle.hasPointerCapture?.(pointerId))handle.releasePointerCapture(pointerId);
    handle.classList.remove('is-dragging');
  }
  function update() {
    if(stopped)return;
    if(!dialog.isConnected||!dialog.open||trigger?.isConnected===false){dismiss();return;}
    const visible=viewport();
    if(visible.width<=0||visible.height<=0)return;
    const anchor=trigger?.getBoundingClientRect?.() || {left:visible.left+8,top:visible.top+8,right:visible.left+8,bottom:visible.top+8,width:0,height:0};
    const nextAnchorKey=key(anchor),nextViewportKey=key(visible);
    const unchanged=last&&nextAnchorKey===anchorKey&&nextViewportKey===viewportKey;
    if(!measure&&unchanged)return;
    const bounds=viewportBounds(visible,options);
    dialog.style.maxWidth=bounds.maxWidth+'px';
    dialog.style.maxHeight=bounds.maxHeight+'px';
    const box=dialog.getBoundingClientRect();
    if(manual){
      manual={left:clamp(manual.left,bounds.left,bounds.right-box.width),top:clamp(manual.top,bounds.top,bounds.bottom-box.height)};
      dialog.style.left=manual.left+'px';dialog.style.top=manual.top+'px';dialog.dataset.popoverPlacement='manual';
      last={...manual,width:box.width,height:box.height,placement:'manual'};anchorKey=nextAnchorKey;viewportKey=nextViewportKey;measure=false;return;
    }
    const size={width:box.width,height:Math.max(box.height,Math.min(finite(options.placementHeight),bounds.maxHeight))};
    // 이력은 짧은 로딩 안내가 실제 목록으로 바뀌면 여유 공간이 더 큰 쪽을 다시 고른다.
    const stable=unchanged&&!options.repositionOnResize;
    const next=positionCallingPopover(anchor,size,visible,{...options,
      ...(stable&&{preferredPlacement:last.placement,minHeight:0})});
    if(stable&&next.placement===last.placement&&!next.overlay){
      // Keep the search box still as its list shrinks. Async details and history can grow
      // beyond the loading message, so reserve the newly measured height before clamping.
      if(Math.abs(next.width-last.width)<1)next.left=clamp(last.left,bounds.left,bounds.right-next.width);
      const boundary=last.placement==='top'?Math.min(bounds.bottom,anchor.top-finite(options.gap,6)):bounds.bottom;
      next.top=clamp(last.top,bounds.top,boundary-next.height);
      next.maxHeight=Math.max(0,Math.min(next.maxHeight,boundary-next.top));
      next.height=Math.min(next.height,next.maxHeight);
    }
    dialog.style.maxHeight=next.maxHeight+'px';dialog.style.left=next.left+'px';dialog.style.top=next.top+'px';
    dialog.dataset.popoverPlacement=next.placement;
    last=next;anchorKey=nextAnchorKey;viewportKey=nextViewportKey;measure=false;
  }
  const tick=()=>{update();if(!stopped)frame=win.requestAnimationFrame(tick);};
  dialog.classList.add('calling-anchored-popup');
  Object.assign(dialog.style,{position:'fixed',margin:'0',inset:'auto',minWidth:'0',minHeight:'0',boxSizing:'border-box'});
  activePopovers.set(dialog,cleanup);dialog.addEventListener('close',cleanup,{once:true});
  if(handle){
    handle.classList.add('calling-popover-drag-handle');
    handle.addEventListener('pointerdown',startDrag);handle.addEventListener('pointermove',moveDrag);
    handle.addEventListener('touchmove',preventDragScroll,{passive:false});
    handle.addEventListener('pointerup',stopDrag);handle.addEventListener('pointercancel',stopDrag);
    handle.addEventListener('lostpointercapture',stopDrag);
  }
  win.addEventListener('resize',invalidate);win.addEventListener('scroll',onScroll,{capture:true,passive:true});
  win.addEventListener('smoa:navigation',dismiss);
  visual?.addEventListener('resize',invalidate);visual?.addEventListener('scroll',invalidate);
  try{if(!dialog.open)dialog.showModal();}
  catch(error){cleanup();throw error;}
  update();
  if(!stopped){observer?.observe(dialog);if(trigger)observer?.observe(trigger);frame=win.requestAnimationFrame(tick);}
  return cleanup;
}
