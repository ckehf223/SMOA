import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createNotionAutosave} from '../frontend/assets/modules/calling-notion-autosave.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const fresh=(id='1')=>({id,rowVersion:1,rounds:[],roundRevisions:{},targetName:'가',residence:'기존',ageText:'30'});
const conflict=()=>Object.assign(new Error(),{status:409,code:'VERSION_CONFLICT'});
function arrange({post,get,delay=5000}={}) {
  const drafts=new Map(), requests=[],reads=[];
  let nextId=0;
  const queue=createNotionAutosave({base:'/test',drafts,paint(){},delay,uuid:()=>String(++nextId),
    api:{get:async(url)=>{reads.push(url);return {item:await get(url)};},
      post:async(url,body)=>{
        const n=requests.push({url,body});
        return post?post(body,n):{item:{...fresh(url.split('/')[3]),...body.fields,rowVersion:body.rowVersion+1}};
      }}});
  function draft(row) {
    if(!drafts.has(row.id))drafts.set(row.id,{id:row.id,rowVersion:row.rowVersion,fields:{},rounds:new Map(),attempts:new Map()});
    return drafts.get(row.id);
  }
  function edit(row,fields,mode) {
    const d=draft(row);
    Object.assign(d.fields,fields);
    queue.changed(row,d,{keys:Object.keys(fields),mode});
  }
  return {requests,reads,queue,drafts,draft,edit};
}

test('IME, typing and note drafts stay local while independent selections save immediately',async()=>{
  const row=fresh();
  const {queue,edit,requests,reads}=arrange({delay:25});
  edit(row,{targetName:'ㄱ'},'hold');
  edit(row,{notesAppend:'첫 문장'},'hold');
  edit(row,{assignedUserId:'12'});
  await wait(50);
  assert.deepEqual(requests.map(r=>r.body.fields),[{assignedUserId:'12'}]);
  edit(row,{targetName:'가나'},'debounce');
  edit(row,{targetName:'가나다'},'debounce');
  await tick();
  assert.equal(requests.length,1);
  await wait(60);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[1].body.fields,{targetName:'가나다'});
  edit(row,{notesAppend:'첫 문장과 다음 문장'});
  assert.equal(await queue.flush(),true);
  assert.deepEqual(requests[2].body.fields,{notesAppend:'첫 문장과 다음 문장'});
  assert.equal(queue.pending,0);
  assert.equal(reads.length,0);
});

test('an older acknowledgement never discards the next edit, including a revert and a queued result',async()=>{
  const row=fresh(),first=Promise.withResolvers();
  const {queue,requests,edit,draft}=arrange({post:async(body,n)=>{
    if(n===1)await first.promise;
    return {item:{...row,...body.fields,rowVersion:n+1}};
  }});
  edit(row,{residence:'변경'});
  await tick();
  assert.equal(queue.pendingField(row,'residence'),true);
  edit(row,{residence:'기존'});
  const d=draft(row);
  d.rounds.set('1',{code:'1',callerName:'가상',callerEmployeeId:'42'});
  d.attempts.set('1',{roundCode:'1',action:'create',requestId:'fixed',result:'통화'});
  queue.changed(row,d);
  const done=queue.flush(row.id);
  await tick();
  assert.equal(requests.length,1);
  first.resolve();
  assert.equal(await done,true);
  assert.equal(requests.length,2);
  assert.equal(requests[1].body.rowVersion,2);
  assert.deepEqual(requests[1].body.fields,{residence:'기존'});
  assert.deepEqual(requests[1].body.rounds,[{code:'1',callerEmployeeId:'42'}]);
  assert.equal(requests[1].body.attempts[0].requestId,'fixed');
  assert.equal(row.rowVersion,3);
  assert.equal(row.residence,'기존');
});

test('rapid cross-row edits cap simultaneous writes at two and drain on navigation',async()=>{
  let active=0,peak=0;
  const rows=Array.from({length:12},(_,i)=>fresh(String(i+1)));
  const {queue,edit,requests}=arrange({post:async (body,n)=>{
    peak=Math.max(peak,++active);
    await tick();active--;return {item:{...rows[n-1],rowVersion:2}};
  }});
  rows.forEach(row=>edit(row,{targetName:'동시'},'debounce'));
  assert.equal(await queue.flush(),true);
  assert.equal(peak,2);assert.equal(requests.length,rows.length);
  assert.equal(queue.pending,0);
});

test('version conflict only rebases an unchanged independent field once and fetches one row',async()=>{
  const row=fresh(),latest={...row,rowVersion:5,ageText:'31'};
  const {queue,edit,requests,reads}=arrange({get:()=>latest,post:async(body,n)=>{
    if(n===1)throw conflict();
    return {item:{...latest,...body.fields,rowVersion:6}};
  }});
  edit(row,{residence:'신규'});
  assert.equal(await queue.flush(),true);
  assert.deepEqual(reads,['/test/items/1/worksheet']);
  assert.deepEqual(requests.map(r=>r.body.rowVersion),[1,5]);
  assert.deepEqual(requests[1].body.fields,{residence:'신규'});
  assert.equal(row.ageText,'31');
  assert.equal(row.residence,'신규');
});

test('same field conflict keeps both values until an explicit resolution',async()=>{
  for (const keep of [true,false]) {
    const row=fresh(),latest={...row,rowVersion:5,residence:'서버'};
    const {queue,edit,requests,draft}=arrange({get:()=>latest,post:async(body,n)=>{
      if(n===1)throw conflict();
      return {item:{...latest,...body.fields,rowVersion:6}};
    }});
    edit(row,{residence:'내 값'});
    assert.equal(await queue.flush(),false);
    const [s]=queue.blocked();
    assert.equal(s.problem.latest.residence,'서버');
    assert.equal(draft(row).fields.residence,'내 값');
    assert.equal(requests.length,1);
    assert.equal(queue.resolve(s,keep),true);
    assert.equal(await queue.flush(),true);
    assert.equal(row.residence,keep?'내 값':'서버');
    assert.equal(requests.length,keep?2:1);
  }
});

test('never rebase direct result, owner, appended notes, assignment or a management attempt',async()=>{
  for (const key of ['callResult','assignedUserId','notesAppend','rounds','attempts']) {
    const row=fresh();
    const {queue,draft,requests}=arrange({post:()=>{throw conflict();},get:()=>({...row,rowVersion:2})});
    const d=draft(row);
    if(d[key])d[key].set('1',{code:'1',action:'edit'});else d.fields[key]='입력';
    queue.changed(row,d);
    assert.equal(await queue.flush(),false,key);
    assert.equal(requests.length,1);
    const [s]=queue.blocked();
    assert.equal(s.problem.kind,'conflict');
    if(key==='attempts')assert.equal(queue.resolve(s,true),false);
    queue.resolve(s,false);
  }
});

test('timeout retry reuses identical request and never re-appends notes or repeats a create',async()=>{
  const row=fresh();
  const {queue,draft,requests}=arrange({post:async(body,n)=>{
    if(n===1)throw new TypeError('lost reply');
    return {item:{...row,rowVersion:3,notes:'기록'},replayed:true};
  }});
  const d=draft(row);
  d.fields.notesAppend='기록';
  d.attempts.set('1',{action:'create',roundCode:'1',requestId:'one-result'});
  queue.changed(row,d);
  assert.equal(await queue.flush(),false);
  const [s]=queue.blocked();
  assert.equal(queue.pendingField(row,'notesAppend'),true);
  assert.equal(await queue.retry(s),true);
  assert.equal(requests[0].body,requests[1].body);
  assert.equal(queue.pending,0);
  assert.equal(row.notes,'기록');
});

test('new management revision returned with an ordinary write blocks the queued assignment',async()=>{
  const row=fresh(),first=Promise.withResolvers();
  const {queue,draft,edit,requests}=arrange({post:()=>first.promise});
  edit(row,{ageText:'31'});
  await tick();
  draft(row).rounds.set('1',{code:'1',callerEmployeeId:'45'});
  queue.changed(row,draft(row));
  first.resolve({item:{...row,rowVersion:2,roundRevisions:{'1':'new'}}});
  assert.equal(await queue.flush(),false);
  assert.equal(queue.blocked()[0].problem.kind,'conflict');
  assert.equal(requests.length,1);
});

test('permission failures pause writes. Unmount cancels timers and ignores late acknowledgements',async()=>{
  const row=fresh();
  const {queue,edit,requests}=arrange({post:()=>{throw Object.assign(Error(),{status:403});}});
  edit(row,{ageText:'31'});
  assert.equal(await queue.flush(),false);
  edit(row,{ageText:'32'});
  assert.equal(await queue.flush(),false);
  assert.equal(requests.length,1);
  queue.stop();
  const second=arrange();
  second.edit(row,{ageText:'33'});
  const done=second.queue.flush();
  await Promise.resolve();
  second.queue.stop();
  assert.equal(await done,false);
  await tick();
  assert.equal(row.ageText,'30');
});
