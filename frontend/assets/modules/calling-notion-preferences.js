// Saved views contain display/query preferences only, never grants or worksheet rows.
export const notionRuleFields = [
  ['targetName','대상자'], ['phone','연락처 끝 4자리'], ['callStatus','콜링 상태'], ['callResult','콜링 결과'],
  ['district','구역'], ['introducerName','인도자'], ['foundDate','찾기일','date'],
  ['manpikConfirmedAt','만픽 확정 날짜','date'], ['sexCode','성별'],
  ['ageText','나이'], ['residence','거주지'], ['preferredPlace','선호 장소'], ['consultTopic','컨설팅 주제'],
  ['notes','콜링 특이사항'], ['manpikInfo','만픽 정보'],
  ...[1,2,3,4,5].map(n => [`round-${n}`,`${n}차 담당자`]),
];
const keys = new Set(notionRuleFields.map(([key]) => key));
const dates = new Set(notionRuleFields.filter(([, , type]) => type === 'date').map(([key]) => key));
const textOperators = [['is','같음'],['isNot','같지 않음'],['contains','포함'],['notContains','포함하지 않음'],
  ['startsWith','다음으로 시작'],['endsWith','다음으로 끝남'],['empty','비어 있음'],['notEmpty','비어 있지 않음']];
const dateOperators = [['is','같음'],['isNot','같지 않음'],['before','이전'],['after','이후'],
  ['onOrBefore','이전 또는 같음'],['onOrAfter','이후 또는 같음'],['between','기간 사이'],['empty','비어 있음'],['notEmpty','비어 있지 않음']];
export const notionRuleOperators = key => dates.has(key) ? dateOperators
  : key === 'district' ? textOperators.filter(([operator]) => ['is','isNot','empty','notEmpty'].includes(operator)) : textOperators;
export const notionDateField = key => dates.has(key);
const parsed = value => { try { return typeof value === 'string' ? JSON.parse(value) : value; } catch { return null; } };
export function readNotionRules(value) {
  const input = parsed(value);
  if (!input || !['and','or'].includes(input.mode) || !Array.isArray(input.conditions)) return {mode:'and',conditions:[]};
  return { mode: input.mode, conditions: input.conditions.slice(0,20).filter(rule => rule && keys.has(rule.key)
    && notionRuleOperators(rule.key).some(([operator]) => operator === rule.operator))
    .map(rule => ({key:rule.key,operator:rule.operator,value:typeof rule.value === 'string' ? rule.value.slice(0,200) : '',
      ...(rule.operator === 'between' && {valueTo:typeof rule.valueTo === 'string' ? rule.valueTo.slice(0,10) : ''})})) };
}
export function readNotionSorts(value, allowed) {
  const input = parsed(value);
  const result = [], seen = new Set();
  if (!Array.isArray(input)) return result;
  for (const sort of input) if (sort && allowed.includes(sort.key) && ['asc','desc'].includes(sort.dir) && !seen.has(sort.key)) {
    result.push({key:sort.key,dir:sort.dir}); seen.add(sort.key); if (result.length === 3) break;
  }
  return result;
}
const queryKeys = new Set(['q','targetName','introducerName','callerEmployeeId','district','callStatus','callResult',
  'foundFrom','foundTo','createdFrom','manpik','roundCode','roundState','phoneLast4','sort','dir','trash','rules','sortBy']);
const sortKeys = ['id','foundDate','callStatus','callResult','targetName','introducerName','district',
  'manpikConfirmedAt','createdAt','updatedAt'];
const clone = value => JSON.parse(JSON.stringify(value));
const cleanName = value => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 50) throw Error('보기 이름을 1~50자로 입력하세요.');
  return value.trim();
};
function cleanSnapshot(input, columnKeys) {
  const query = {};
  for (const [key, value] of Object.entries(input?.query || {})) {
    if (!queryKeys.has(key)) continue;
    if (key === 'trash') query[key] = value === true;
    else if (typeof value === 'string' && value.length <= (key === 'rules' ? 12000 : 4000)) query[key] = value;
  }
  if (query.sort && !sortKeys.includes(query.sort)) { delete query.sort; delete query.dir; }
  if (query.rules) query.rules = JSON.stringify(readNotionRules(query.rules));
  if (query.sortBy) query.sortBy = JSON.stringify(readNotionSorts(query.sortBy,sortKeys));
  const columns = {};
  for (const [key, rule] of Object.entries(input?.columns || {})) if (keys.has(key) && rule && Array.isArray(rule.values)) {
    columns[key] = { values: [...new Set(rule.values.filter(value => typeof value === 'string' && value.length <= 200))].slice(0,100), exclude: rule.exclude === true };
  }
  const member = input?.member;
  const saved = {query,columns,member:member && typeof member.id === 'string' && member.id.length <= 100
    ? {id:member.id,name:typeof member.name === 'string' ? member.name.slice(0,100) : ''} : null};
  const columnLayout = Array.isArray(input?.columnLayout)
    ? [...new Set(input.columnLayout.filter(key => columnKeys.includes(key)))].slice(0,40) : [];
  return {saved,columnLayout,...(input?.columnLayoutVersion===2&&{columnLayoutVersion:2})};
}
export function createNotionViewLibrary({accountId,libraryId='',storage,columnKeys=[]}) {
  const storageKey = 'smoa.calling-notion.views.v1.' + encodeURIComponent(String(libraryId)) + '.' + encodeURIComponent(String(accountId));
  let views = [];
  try {
    const raw = storage?.getItem(storageKey);
    const loaded = raw && raw.length <= 200000 ? JSON.parse(raw) : [];
    if (Array.isArray(loaded)) views = loaded.slice(0,30).filter(view => view && /^custom-[a-zA-Z0-9-]{1,80}$/.test(view.key)
      && typeof view.label === 'string' && view.label.trim() && view.label.length <= 50)
      .map(view => ({key:view.key,label:view.label.trim(),custom:true,...cleanSnapshot({...view.saved,
        columnLayout:view.columnLayout,columnLayoutVersion:view.columnLayoutVersion},columnKeys)}));
    views = views.filter((view,index) => views.findIndex(item => item.key === view.key) === index);
  } catch { /* Corrupt or unavailable browser storage cannot block the worksheet. */ }
  function persist(next) {
    const encoded=JSON.stringify(next);
    if(encoded.length>200000)throw Error('저장할 보기 설정이 너무 큽니다. 조건이나 저장된 보기를 줄여 주세요.');
    try { if(!storage)throw Error('unavailable');storage.setItem(storageKey,encoded); }
    catch { throw Error('이 브라우저에서 보기를 저장할 수 없습니다. 저장 공간과 브라우저 설정을 확인하세요.'); }
    views = next;
  }
  return {
    list: () => clone(views),
    get: key => { const view = views.find(view => view.key === key); return view ? clone(view) : null; },
    save(name,snapshot,key) {
      const label = cleanName(name), index = views.findIndex(view => view.key === key);
      if (key && index < 0) throw Error('저장할 보기를 다시 선택하세요.');
      if (index < 0 && views.length >= 30) throw Error('저장한 보기 30개 중 사용하지 않는 보기를 삭제하세요.');
      const view = {key:index >= 0 ? key : 'custom-' + crypto.randomUUID(),label,custom:true,
        ...cleanSnapshot({...snapshot,columnLayoutVersion:2},columnKeys)};
      persist(index >= 0 ? views.map(item => item.key === key ? view : item) : [...views,view]);
      return clone(view);
    },
    rename(key,name) {
      if (!views.some(view => view.key === key)) throw Error('이름을 바꿀 보기를 다시 선택하세요.');
      const label = cleanName(name); persist(views.map(view => view.key === key ? {...view,label} : view));
      return clone(views.find(view => view.key === key));
    },
    remove(key) { persist(views.filter(view => view.key !== key)); },
  };
}

const sharedEndpoint = '/api/programs/callingSheetNotion/notion/views';
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const sharedFailure = message => Object.assign(new Error(message),{code:'INVALID_SHARED_VIEWS'});
const forbidden = () => Object.assign(new Error('공용 보기를 수정할 권한이 없습니다.'),{status:403,code:'ACCESS_DENIED'});

function sharedState(value, columnKeys) {
  if (!object(value) || typeof value.revision !== 'string' || !value.revision || value.revision.length > 200
      || typeof value.writable !== 'boolean' || !Array.isArray(value.views) || value.views.length > 30)
    throw sharedFailure('공용 보기 응답을 확인할 수 없습니다. 다시 조회해 주세요.');
  const ids = new Set();
  const views = value.views.map(view => {
    if (!object(view) || !/^custom-[a-zA-Z0-9-]{1,80}$/.test(view.key) || ids.has(view.key)
        || typeof view.label !== 'string' || !view.label.trim() || view.label.trim().length > 50
        || !object(view.saved) || !object(view.saved.query) || !object(view.saved.columns)
        || !Array.isArray(view.columnLayout) || view.columnLayoutVersion!==undefined&&view.columnLayoutVersion!==2)
      throw sharedFailure('공용 보기 응답을 확인할 수 없습니다. 다시 조회해 주세요.');
    ids.add(view.key);
    return {key:view.key,label:view.label.trim(),custom:true,
      ...cleanSnapshot({...view.saved,columnLayout:view.columnLayout,columnLayoutVersion:view.columnLayoutVersion},columnKeys)};
  });
  return {revision:value.revision,writable:value.writable,views};
}

/** Shared view preferences live on the server. A failed save never changes the cached view list. */
/** endpoint: 같은 공용 보기를 다른 메뉴 권한으로 읽고 쓸 때의 경로(기본은 콜링시트). */
export async function loadNotionViewLibrary({api,columnKeys=[],endpoint=sharedEndpoint}) {
  let state = sharedState(await api.get(endpoint),columnKeys), pending = false;
  const publicView = view => ({...clone(view),shared:true,sharedRevision:state.revision});
  async function persist(next) {
    if (!state.writable) throw forbidden();
    if (pending) throw Error('공용 보기를 저장하고 있습니다. 잠시 후 다시 시도하세요.');
    const payload = {revision:state.revision,views:clone(next)};
    if (new TextEncoder().encode(JSON.stringify(payload)).length > 200000)
      throw Error('저장할 보기 설정이 너무 큽니다. 조건이나 저장된 보기를 줄여 주세요.');
    pending = true;
    try {
      const loaded = await api.put(endpoint,payload);
      state = sharedState(loaded,columnKeys);
    } catch (error) {
      if (error.status === 409) throw Object.assign(new Error('다른 사용자가 공용 보기를 변경했습니다. 공용 보기 새로고침 후 다시 저장해 주세요.'),
        {status:409,code:error.code || 'SHARED_VIEW_CONFLICT'});
      throw error;
    } finally { pending = false; }
  }
  return {
    get writable() { return state.writable; },
    list: () => state.views.map(publicView),
    get: key => { const view=state.views.find(view=>view.key===key);return view?publicView(view):null; },
    async refresh() {
      if (pending) throw Error('공용 보기를 저장하고 있습니다. 잠시 후 다시 조회하세요.');
      const loaded=await api.get(endpoint);
      state=sharedState(loaded,columnKeys);
      return state.views.map(publicView);
    },
    async save(name,snapshot,key) {
      const label=cleanName(name),index=state.views.findIndex(view=>view.key===key);
      if(key&&index<0)throw Error('저장할 공용 보기를 다시 선택하세요.');
      if(index<0&&state.views.length>=30)throw Error('공용 보기 30개 중 사용하지 않는 보기를 삭제하세요.');
      const view={key:index>=0?key:'custom-'+crypto.randomUUID(),label,custom:true,
        ...cleanSnapshot({...snapshot,columnLayoutVersion:2},columnKeys)};
      await persist(index>=0?state.views.map(item=>item.key===key?view:item):[...state.views,view]);
      return publicView(state.views.find(item=>item.key===view.key));
    },
    async rename(key,name) {
      if(!state.views.some(view=>view.key===key))throw Error('이름을 바꿀 공용 보기를 다시 선택하세요.');
      const label=cleanName(name);
      await persist(state.views.map(view=>view.key===key?{...view,label}:view));
      return publicView(state.views.find(view=>view.key===key));
    },
    async remove(key) {
      if(!state.views.some(view=>view.key===key))throw Error('삭제할 공용 보기를 다시 선택하세요.');
      await persist(state.views.filter(view=>view.key!==key));
    },
  };
}
