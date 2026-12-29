import assert from 'node:assert/strict';
import test from 'node:test';
import { positionCallingPopover, showCallingPopover } from '../frontend/assets/modules/calling-popover.js';

const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
const desktop={width:1200,height:800};
function inside(position,viewport,margin=8) {
  const left=viewport.left||0,top=viewport.top||0;
  assert.ok(position.left>=left+margin);
  assert.ok(position.top>=top+margin);
  assert.ok(position.left+position.width<=left+viewport.width-margin);
  assert.ok(position.top+position.height<=top+viewport.height-margin);
}

test('popover aligns precisely with the control and stays inside the viewport edges',()=>{
  const anchor=rect(400,100,120,32),size={width:320,height:240};
  for(const [align,left] of [['start',400],['end',200],['center',300]]) {
    const placed=positionCallingPopover(anchor,size,desktop,{align});
    assert.equal(placed.placement,'bottom');assert.equal(placed.left,left);assert.equal(placed.top,138);
    inside(placed,desktop);
  }
  const edge=positionCallingPopover(rect(1120,100,50,32),size,desktop);
  assert.equal(edge.left,872);inside(edge,desktop);
});

test('popover flips above a low control and places a tall desktop form to its side',()=>{
  const anchor=rect(600,650,100,30);
  const above=positionCallingPopover(anchor,{width:320,height:250},desktop);
  assert.equal(above.placement,'top');assert.equal(above.top,394);
  assert.ok(above.top+above.height<anchor.top);inside(above,desktop);
  const tallAnchor=rect(600,250,100,32);
  const side=positionCallingPopover(tallAnchor,{width:320,height:700},desktop);
  assert.equal(side.placement,'left');assert.equal(side.left,274);
  assert.ok(side.left+side.width<tallAnchor.left);inside(side,desktop);
  const preferred=positionCallingPopover(rect(100,100,80,30),{width:200,height:120},desktop,{preferSide:true});
  assert.equal(preferred.placement,'right');assert.equal(preferred.left,186);
});

test('a tall mobile form uses the available space without covering its control',()=>{
  const mobile={width:390,height:600},anchor=rect(24,90,90,32);
  const placed=positionCallingPopover(anchor,{width:600,height:1000},mobile,{preferSide:true});
  assert.equal(placed.placement,'bottom');assert.equal(placed.maxWidth,374);
  assert.equal(placed.maxHeight,464);assert.equal(placed.height,464);
  assert.equal(placed.top,128);assert.equal(placed.overlay,false);inside(placed,mobile);
  const limited=positionCallingPopover(anchor,{width:350,height:700},mobile,{maxHeight:240});
  assert.equal(limited.height,240);assert.equal(limited.maxHeight,240);
});

test('visual viewport offsets and an on-screen keyboard bound every side',()=>{
  const visible={left:40,top:240,width:350,height:320},anchor=rect(80,300,90,30);
  const placed=positionCallingPopover(anchor,{width:300,height:250},visible);
  assert.equal(placed.left,80);assert.equal(placed.top,336);assert.equal(placed.height,216);inside(placed,visible);
  const keyboard={width:390,height:200};
  const above=positionCallingPopover(rect(50,100,100,32),{width:374,height:600},keyboard);
  assert.equal(above.placement,'top');assert.equal(above.height,86);inside(above,keyboard);
});

test('an unavoidable overlay and a tiny viewport remain finite and bounded',()=>{
  const mobile={width:390,height:600};
  const overlay=positionCallingPopover(rect(0,0,390,600),{width:374,height:300},mobile);
  assert.equal(overlay.overlay,true);inside(overlay,mobile);
  const tiny=positionCallingPopover(rect(0,0,10,10),{width:300,height:400},{width:10,height:10});
  assert.deepEqual([tiny.left,tiny.top,tiny.width,tiny.height],[5,5,0,0]);
  for(const value of Object.values(tiny).filter(value=>typeof value==='number'))assert.ok(Number.isFinite(value));
});

function runtime({anchor=rect(400,650,100,30),height=250,width=320}={}) {
  class Target {
    listeners=new Map();
    addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);}
    removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
    fire(type,event={}){for(const fn of [...this.listeners.get(type)||[]])fn({target:this,...event});}
    listenerCount(){return [...this.listeners.values()].reduce((count,items)=>count+items.size,0);}
  }
  const frames=new Map(),observers=[];
  let frameId=0;
  const win=Object.assign(new Target(),{innerWidth:1200,innerHeight:800,
    requestAnimationFrame(fn){frames.set(++frameId,fn);return frameId;},
    cancelAnimationFrame(id){frames.delete(id);},
    ResizeObserver:class {constructor(fn){this.fn=fn;this.disconnected=false;observers.push(this);}observe(){}disconnect(){this.disconnected=true;}}
  });
  win.visualViewport=Object.assign(new Target(),{width:1200,height:800,offsetLeft:0,offsetTop:0});
  const trigger={isConnected:true,getBoundingClientRect:()=>anchor};
  const dialog=Object.assign(new Target(),{
    ownerDocument:{defaultView:win},style:{},dataset:{},classList:new Set(),isConnected:true,open:false,
    naturalHeight:height,naturalWidth:width,
    showModal(){this.open=true;},close(){this.open=false;this.fire('close');},contains(target){return target===this;},
    getBoundingClientRect(){return rect(parseFloat(this.style.left)||0,parseFloat(this.style.top)||0,
      Math.min(this.naturalWidth,parseFloat(this.style.maxWidth)||Infinity),
      Math.min(this.naturalHeight,parseFloat(this.style.maxHeight)||Infinity));}
  });
  return {dialog,trigger,win,observers,frames,handle:new Target(),
    move(value){anchor=value;},
    resize(){observers[0].fn();},
    step(){const pending=[...frames.values()];frames.clear();for(const fn of pending)fn();}
  };
}

test('native modal opens synchronously and search keeps the input position stable',()=>{
  const env=runtime();
  const cleanup=showCallingPopover(env.dialog,env.trigger);
  assert.equal(env.dialog.open,true);assert.ok(env.dialog.classList.has('calling-anchored-popup'));
  assert.equal(env.dialog.dataset.popoverPlacement,'top');assert.equal(env.dialog.style.top,'394px');
  env.dialog.naturalHeight=100;env.resize();env.step();
  assert.equal(env.dialog.style.top,'394px');
  env.dialog.naturalHeight=250;env.resize();env.step();
  assert.equal(env.dialog.style.top,'394px');assert.equal(env.dialog.style.maxHeight,'250px');
  env.dialog.naturalHeight=150;env.move(rect(100,100,100,30));env.step();
  assert.equal(env.dialog.dataset.popoverPlacement,'bottom');assert.equal(env.dialog.style.top,'136px');
  cleanup();
  assert.equal(env.frames.size,0);assert.equal(env.win.listenerCount(),0);
  assert.equal(env.win.visualViewport.listenerCount(),0);assert.ok(env.observers.every(observer=>observer.disconnected));
});

test('side popover search stays fixed and height is capped before its bottom can escape',()=>{
  const env=runtime({anchor:rect(600,250,100,30),height:700});
  showCallingPopover(env.dialog,env.trigger);
  assert.equal(env.dialog.dataset.popoverPlacement,'left');assert.equal(env.dialog.style.top,'92px');
  env.dialog.naturalHeight=100;env.resize();env.step();
  assert.equal(env.dialog.style.top,'92px');
  env.dialog.naturalHeight=700;env.resize();env.step();
  assert.equal(env.dialog.style.top,'92px');assert.equal(env.dialog.style.maxHeight,'700px');
  env.dialog.naturalHeight=1000;env.resize();env.step();
  assert.equal(env.dialog.style.top,'8px');assert.equal(env.dialog.style.maxHeight,'784px');
  env.dialog.close();assert.equal(env.frames.size,0);
});

test('history and detail popovers can expand after a small loading message near the bottom',()=>{
  for(const preferSide of [true,false]) {
    const env=runtime({anchor:rect(610,720,90,36),height:110});
    showCallingPopover(env.dialog,env.trigger,{preferSide});
    env.dialog.naturalHeight=560;env.resize();env.step();
    assert.equal(env.dialog.dataset.popoverPlacement,preferSide?'left':'top');
    assert.equal(env.dialog.style.top,preferSide?'232px':'154px');
    assert.equal(env.dialog.getBoundingClientRect().height,560);
  }
});

test('history remeasures after loading and keeps the full space above a low trigger',()=>{
  const env=runtime({anchor:rect(310,670,54,36),width:374,height:68});
  env.win.visualViewport.width=390;
  showCallingPopover(env.dialog,env.trigger,{preferSide:true,repositionOnResize:true});
  assert.equal(env.dialog.dataset.popoverPlacement,'bottom');
  env.resize();env.step();
  env.dialog.naturalHeight=270;env.resize();env.step();
  assert.equal(env.dialog.dataset.popoverPlacement,'top');
  assert.equal(env.dialog.getBoundingClientRect().bottom,664);
  assert.equal(env.dialog.getBoundingClientRect().height,270);
  env.resize();env.step();
  env.dialog.naturalHeight=408;env.resize();env.step();
  assert.equal(env.dialog.getBoundingClientRect().height,408);
  assert.equal(env.dialog.getBoundingClientRect().bottom,664);
});

test('a loading member picker reserves usable list space instead of opening a tiny editor below a low row',()=>{
  const env=runtime({anchor:rect(30,600,90,36),height:110});
  showCallingPopover(env.dialog,env.trigger,{maxHeight:420,placementHeight:420});
  assert.equal(env.dialog.dataset.popoverPlacement,'top');
  const initialTop=env.dialog.style.top;
  env.dialog.naturalHeight=420;env.resize();env.step();
  assert.equal(env.dialog.dataset.popoverPlacement,'top');
  assert.equal(env.dialog.style.top,initialTop);
  assert.equal(env.dialog.getBoundingClientRect().height,420);
  assert.ok(env.dialog.getBoundingClientRect().bottom<=600);
});

test('member picker drag stays on screen and suppresses touch scrolling only during a header drag',()=>{
  const {dialog,trigger,handle}=runtime({width:350,height:420});
  Object.assign(handle,{classList:{add(){},remove(){}},setPointerCapture(){}});
  dialog.querySelector=()=>handle;
  showCallingPopover(dialog,trigger,{maxHeight:420,placementHeight:420});
  let blocked=0;
  const touch=()=>handle.fire('touchmove',{cancelable:true,preventDefault(){blocked++;}});
  const pointer={pointerId:1,button:0,clientX:405,clientY:242,preventDefault(){}};
  handle.fire('pointerdown',{...pointer,target:{closest:()=>true}});
  touch();assert.equal(blocked,0);
  handle.fire('pointerdown',pointer);
  handle.fire('pointermove',{...pointer,clientX:1800,clientY:1200});
  touch();assert.equal(blocked,1);
  assert.equal(dialog.dataset.popoverPlacement,'manual');
  assert.equal(dialog.style.left,'842px');assert.equal(dialog.style.top,'372px');
  handle.fire('pointerup',pointer);
  touch();assert.equal(blocked,1);
  dialog.close();assert.equal(handle.listenerCount(),0);
});

test('viewport changes reposition; close, navigation, and disconnection release every listener',()=>{
  for(const end of ['close','navigate','disconnect','dialogDisconnected']) {
    const env=runtime({anchor:rect(50,100,100,32),height:600,width:374});
    showCallingPopover(env.dialog,env.trigger);
    Object.assign(env.win.visualViewport,{width:390,height:200});
    env.win.visualViewport.fire('resize');env.step();
    assert.equal(env.dialog.dataset.popoverPlacement,'top');assert.equal(env.dialog.style.top,'8px');
    assert.equal(env.dialog.style.maxHeight,'86px');
    if(end==='close')env.dialog.close();
    if(end==='navigate')env.win.fire('smoa:navigation');
    if(end==='disconnect'){env.trigger.isConnected=false;env.step();}
    if(end==='dialogDisconnected'){env.dialog.isConnected=false;env.step();}
    assert.equal(env.frames.size,0,end);assert.equal(env.win.listenerCount(),0,end);
    assert.equal(env.win.visualViewport.listenerCount(),0,end);
    assert.equal(env.dialog.listenerCount(),0,end);assert.ok(env.observers.every(observer=>observer.disconnected),end);
  }
});

test('a failed native show cleans up before propagating its exception',()=>{
  const env=runtime();env.dialog.showModal=()=>{throw new Error('not connected');};
  assert.throws(()=>showCallingPopover(env.dialog,env.trigger),/not connected/);
  assert.equal(env.win.listenerCount(),0);assert.equal(env.win.visualViewport.listenerCount(),0);
  assert.equal(env.dialog.listenerCount(),0);assert.equal(env.frames.size,0);
});
