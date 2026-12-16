// The draft stays visible until the exact payload has been acknowledged. Only a
// change to an independent, unchanged text field is safe to retry automatically.
const independent = new Set(['targetName', 'introducerName', 'sexCode', 'ageText', 'residence',
  'preferredPlace', 'consultTopic', 'manpikInfo', 'manpikConfirmedAt']);
const hasEdits = d => d.rounds.size || d.attempts.size || Object.keys(d.fields).length;
const equal = (a,b) => (a ?? '') === (b ?? '');
const timeout = ms => globalThis.AbortSignal?.timeout?.(ms);
export const callsChanged = (before={}, after={}) =>
  Object.keys({...before,...after}).some(code=>before[code]!==after[code]);
const callEdit = draft => draft.rounds.size || draft.attempts.size ||
  Object.hasOwn(draft.fields,'callResult') || Object.hasOwn(draft.fields,'assignedUserId');
const canMerge = (old, latest, draft) => !draft.rounds.size && !draft.attempts.size &&
  equal(old.targetId, latest.targetId) && !latest.deleted &&
  Object.keys(draft.fields).every(key => independent.has(key) && equal(old[key],latest[key]));
const clearSent = (draft, sent) => {
  for (const [key,value] of Object.entries(sent.fields))
    if (draft.fields[key] === value) delete draft.fields[key];
  for (const [code,value] of sent.rounds)
    if (draft.rounds.get(code) === value) draft.rounds.delete(code);
  for (const [code,value] of sent.attempts)
    if (draft.attempts.get(code) === value) draft.attempts.delete(code);
};

export function replaceWorksheetRow(row, latest) {
  // Optional values such as the phone and the last attempt can disappear.
  for (const key of Object.keys(row)) if (!Object.hasOwn(latest,key)) delete row[key];
  Object.assign(row,latest);
}

export function createNotionAutosave({ api, base, drafts, paint, committed, delay=1000,
    limit=2, uuid=()=>crypto.randomUUID() }) {
  const states = new Map(), ready = new Set();
  let active=0, scheduled=false, stopped=false, generation=0;
  const blocked = () => [...states.values()].filter(s=>s.problem);
  function state(row, draft) {
    let entry=states.get(row.id);
    if (!entry) {
      entry={row,draft,timers:new Map(),held:new Set(),waiters:[],flight:null,problem:null,merges:0};
      states.set(row.id,entry);
    }
    return entry;
  }
  function stopTimer(s,key) {
    clearTimeout(s.timers.get(key));
    s.timers.delete(key);
  }
  function cancelTimers(s) {
    for(const key of s.timers.keys())stopTimer(s,key);
  }
  const sendable = s => s.draft.rounds.size || s.draft.attempts.size ||
    Object.keys(s.draft.fields).some(key=>!s.held.has(key) && !s.timers.has(key));
  function settle(s,ok) {
    s.waiters.splice(0).forEach(resolve=>resolve(ok));
  }
  function forget(s) {
    cancelTimers(s);
    ready.delete(s);
    states.delete(s.row.id);
    drafts.delete(s.row.id);
  }
  function schedule(s) {
    if(stopped || states.get(s.row.id)!==s)return;
    if (!s.flight && !s.problem && !hasEdits(s.draft)) {
      forget(s);
      settle(s,true);
    } else if(s.problem) {
      ready.delete(s);
      settle(s,false);
    } else if(!s.flight && (s.retry || sendable(s))) {
      ready.add(s);
      if(!scheduled){scheduled=true; queueMicrotask(pump);}
    } else if(!s.flight) {
      ready.delete(s);
      settle(s,false);
    }
    paint(s.row);
  }
  function changed(row,draft,{keys=[],mode='now'}={}) {
    const s=state(row,draft);
    generation++;
    if(s.problem?.kind==='invalid' && ![...draft.attempts.values()].some(a=>a.action==='reset'))s.problem=null;
    for(const key of keys) {
      stopTimer(s,key);
      s.held.delete(key);
      if(!Object.hasOwn(draft.fields,key))continue;
      if(mode==='hold')s.held.add(key);
      if(mode==='debounce')s.timers.set(key,setTimeout(()=>{
        s.timers.delete(key);
        schedule(s);
      },delay));
    }
    schedule(s);
  }
  function snapshot(s) {
    const {row,draft}=s;
    const fields=Object.fromEntries(Object.entries(draft.fields).filter(([key])=>!s.held.has(key)&&!s.timers.has(key)));
    const rounds=new Map(draft.rounds),attempts=new Map(draft.attempts);
    const body={operationId:uuid(),rowVersion:draft.rowVersion,fields,roundRevisions:row.roundRevisions||{},
      rounds:[...rounds.values()].map(({callerName,...assignment})=>assignment),
      attempts:[...attempts.values()]};
    return {body,fields,rounds,attempts};
  }
  function pump() {
    scheduled=false;
    while(!stopped && active<limit && ready.size) {
      const [s]=ready;
      ready.delete(s);
      if(s.problem || s.flight || !s.retry&&!sendable(s))continue;
      active++;
      s.flight=s.retry||snapshot(s);
      s.retry=null;
      paint(s.row);
      void save(s).finally(()=>{active--;pump();});
    }
  }
  function install(s,latest) {
    replaceWorksheetRow(s.row,latest);
    s.draft.rowVersion=latest.rowVersion;
    generation++;
  }
  function validate(s,response) {
    const latest=response?.item;
    if(!latest || latest.id!==s.row.id || latest.rowVersion==null ||
       Number(latest.rowVersion)<Number(s.draft.rowVersion)) throw Error('저장 결과를 확인하지 못했습니다.');
    return latest;
  }
  async function recover(s,e) {
    // Never rebroadcast an obsolete write blindly, even if only another
    // person's notes or round assignment has changed.
    try {
      const latest=validate(s,await api.get(base+'/items/'+s.row.id+'/worksheet',{signal:timeout(15000)}));
      if(stopped)return;
      if(!s.merges && (!e.code || e.code==='VERSION_CONFLICT') && canMerge(s.row,latest,s.draft) && latest.rowVersion!==s.row.rowVersion) {
        install(s,latest);
        s.merges++;
      } else s.problem={kind:'conflict',latest,error:e};
    } catch(error) {
      s.problem={kind:'reload',error};
    }
  }
  async function save(s) {
    const sent=s.flight;
    let response,latest;
    try {
      response=await api.post(base+'/items/'+s.row.id+'/autosave',sent.body,{signal:timeout(20000)});
      latest=validate(s,response);
    } catch(error) {
      if(stopped)return;
      if(error.status===409)await recover(s,error);
      else if(!error.status || error.status>=500 || error.status===408 || error.status===429)
        s.problem={kind:'uncertain',sent,error};
      else s.problem={kind:error.status===400||error.status===422?'invalid':'refused',error};
    }
    if(stopped)return;
    if(latest) {
      clearSent(s.draft,sent);
      // A replay can return a newer version, including intervening edits.
      // Do not transplant edits typed while awaiting that response onto it.
      const interveningCall=!sent.attempts.size && callEdit(s.draft) &&
        callsChanged(sent.body.roundRevisions,latest.roundRevisions);
      if(interveningCall || (response.replayed && hasEdits(s.draft) && !canMerge(s.row,latest,s.draft)))
        s.problem={kind:'conflict',latest};
      else install(s,latest);
      s.merges=0;
    }
    s.flight=null;
    schedule(s);
    if(latest)committed?.(s.row,sent.body,response.replayed);
  }
  function pendingField(row,name) {
    const s=states.get(row.id);
    const sent=s?.flight||s?.retry||s?.problem?.sent;
    return !!sent && (name.startsWith('round:')?sent.rounds.has(name.slice(6)):Object.hasOwn(sent.fields,name));
  }
  function flush(id) {
    const list=id==null?[...states.values()]:[states.get(id)].filter(Boolean);
    return Promise.all(list.map(s=>new Promise(resolve=>{
      cancelTimers(s);
      // Appended notes are one logical entry. Flush only on explicit completion,
      // blur or navigation. Never send text in the middle of IME composition.
      if(id==null)s.held.delete('notesAppend');
      s.waiters.push(resolve);
      schedule(s);
    }))).then(results=>results.every(Boolean));
  }
  async function retry(s) {
    if(!s.problem || s.flight || states.get(s.row.id)!==s)return false;
    if(s.problem.kind==='conflict')return false;
    const {kind,sent,error}=s.problem;
    s.problem=null;
    if(kind==='reload') {
      s.flight={fields:{},rounds:new Map()};
      paint(s.row);
      await recover(s,error);
      s.flight=null;
    } else if(sent) s.retry=sent; // Same operation ID, version and values.
    return flush(s.row.id);
  }
  function resolve(s,keepLocal) {
    if(!s.problem || states.get(s.row.id)!==s || s.flight)return false;
    if(keepLocal && (!s.problem.latest || callEdit(s.draft)))return false;
    if(s.problem.latest)install(s,s.problem.latest);
    s.problem=null;
    if(!keepLocal){
      forget(s);
      settle(s,false);
      paint(s.row);
    } else {
      s.merges=1;
      cancelTimers(s);
      schedule(s);
    }
    return true;
  }
  function stop() {
    stopped=true;
    for(const s of states.values()) {cancelTimers(s);settle(s,false);}
    ready.clear();states.clear();drafts.clear();
  }
  return {changed,flush,retry,resolve,pendingField,blocked,stop,
    entry:id=>states.get(id), get generation(){return generation;},get pending(){return states.size;},
    get sending(){return active>0||ready.size>0;}};
}
