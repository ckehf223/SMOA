// 콜링 배분 화면의 순수 계산. 화면·API와 분리해 node 테스트로 검증한다.
// 담당 지정과 결과 저장은 콜링시트의 차수 담당(1~5차)과 차수별 결과를 그대로 쓴다.

export const ROUND_CODES = ['1', '2', '3', '4', '5'];
/** 다시 연락하지 않는 결과. 표기 차이(띄어쓰기)는 비교 전에 없앤다. */
export const FINAL_RESULTS = ['만남픽스', '만픽', '거절', '비합', '차단', '다른번호', '없는번호', '구역자체콜링'];
const CALLBACK_WORDS = ['재콜', '재통화', '회신'];

const squash = value => String(value ?? '').replace(/\s+/g, '');
const caller = round => String(round?.callerName ?? '').trim();
const hasCaller = round => Boolean(caller(round) || squash(round?.callerEmployeeId) || squash(round?.callerUserId));
export const DUPLICATE_ASSIGNMENT_MESSAGE = '같은 대상자로 보이는 행이 여러 건입니다. 중복 여부를 확인한 뒤 배분하세요.';

export function isFinalResult(result) {
  const key = squash(result);
  return Boolean(key) && FINAL_RESULTS.some(word => key.includes(word));
}

export function isCallbackResult(result) {
  const key = squash(result);
  return Boolean(key) && CALLBACK_WORDS.some(word => key.includes(word));
}

function assignedRounds(row) {
  return (row.rounds || []).filter(round => ROUND_CODES.includes(String(round.code)) && hasCaller(round))
    .sort((a, b) => Number(a.code) - Number(b.code));
}

// 대표 결과만으로는 완료 차수를 알 수 없다. 통화 초기화 후에도 별도 노션 이관 결과는 남는다.
function hasRoundResult(row, code, draft) {
  if (squash(row.roundMigrated?.[code])) return true;
  const edit = draft?.attempts?.get(code);
  if (edit) return edit.action !== 'reset';
  return Boolean(row.roundResults?.[code] || row.roundRevisions?.[code] || String(row.latestAttempt?.roundCode) === code);
}

/** 표시·배분 모두 담당자와 실제 결과 중 가장 높은 정규 차수를 사용한다. */
export function highestCallingRound(row, draft) {
  return ROUND_CODES.findLast(code => {
    const change = draft?.rounds?.get(code);
    return hasRoundResult(row, code, draft) || (change
      ? !change.remove && hasCaller(change)
      : row.rounds?.some(round => String(round.code) === code && hasCaller(round)));
  }) || '0';
}

export function roundDone(row, code) {
  const key = String(code);
  return hasRoundResult(row, key) || (ROUND_CODES.includes(key) && key < highestCallingRound(row));
}

// 배분일과 시트의 대표 결과는 무관하다. 마지막 정규 차수에 연결된 결과만 확인한다.
export function pendingRound(row) {
  const last = assignedRounds(row).at(-1);
  return last && !roundDone(row, last.code) ? last : null;
}

export function canPickForAssignment(row) {
  return !row.assignmentDuplicate && !pendingRound(row);
}

/**
 * 배분 후보 판정. 다음 회차·미완료·신규·제외를 구분하고 배분할 차수를 정한다.
 * reason: new | next | pending | excluded
 */
export function classifyCandidate(row) {
  const result = String(row.callResult ?? '').trim();
  const callback = isCallbackResult(result);
  if (row.assignmentDuplicate) return { reason: 'excluded', why: DUPLICATE_ASSIGNMENT_MESSAGE, roundCode: null, callback };
  if (isFinalResult(result)) return { reason: 'excluded', why: `종결 결과(${result})`, roundCode: null, callback };
  const highest = highestCallingRound(row);
  if (highest === '0') return { reason: result ? 'next' : 'new', roundCode: '1', callback };
  const last = assignedRounds(row).find(round => String(round.code) === highest);
  if (last && !hasRoundResult(row, highest)) {
    return { reason: 'pending', roundCode: String(last.code), currentCaller: caller(last), currentCallerId: last.callerEmployeeId || '',
      why: `${last.code}차 ${caller(last) || '담당'} 결과 미입력`, callback };
  }
  const next = Number(highest) + 1;
  if (next > 5) return { reason: 'excluded', why: '5차까지 완료', roundCode: null, callback };
  return { reason: 'next', roundCode: String(next), previousCaller: caller(last), previousCallerId: last?.callerEmployeeId || '', callback };
}

const PRIORITY = { pending: 1, next: 2, new: 3, excluded: 9 };
export function candidatePriority(row, info = classifyCandidate(row)) {
  return (info.callback ? 0 : 10) + PRIORITY[info.reason];
}

/** 같은 콜링자에게 배분된 여러 차수를 각 배분일 기준으로 구분한다. */
export function myTasks(row, memberId, memberName, from, to) {
  const id = String(memberId ?? ''), name = String(memberName ?? '').trim();
  const mine = assignedRounds(row).filter(round => (id && String(round.callerEmployeeId ?? '') === id)
    || (!round.callerEmployeeId && name && caller(round) === name));
  return mine.filter(round => {
    if (!from && !to) return true;
    if (!round.assignedAt) return false;
    const day = koreaDay(new Date(round.assignedAt));
    return (!from || day >= from) && (!to || day <= to);
  }).map(round => {
    const migrated = row.roundMigrated?.[round.code];
    const result = row.roundResults?.[round.code] || (migrated ? { result: migrated, migrated: true } : null);
    return { roundCode: String(round.code), done: roundDone(row, String(round.code)), result };
  });
}

export function myTask(row, memberId, memberName) {
  return myTasks(row, memberId, memberName).at(-1) || null;
}

// 이전 결과는 해당 차수보다 앞선 최근 기록이다. 시트 전체의 최신 통화는 다른 차수일 수 있다.
export function previousResult(row, task) {
  const latest = row.latestAttempt;
  if (!task.done && row.callResult && (!latest || Number(latest.roundCode) < Number(task.roundCode)))
    return row.callResult;
  for (let n = Number(task.roundCode) - 1; n >= 1; --n) {
    const prior = row.roundResults?.[n]?.result || row.roundMigrated?.[n];
    if (prior) return prior;
  }
  for (const code of ['001', '6', '0']) {
    const prior = row.roundResults?.[code]?.result || row.roundMigrated?.[code];
    if (prior) return prior;
  }
  return '';
}

export function isManpikResult(result) {
  return ['만픽', '만남픽스'].includes(squash(result));
}

/**
 * 선택한 대상을 콜링자에게 나눈다.
 * people: [{id, name, load(오늘 배분 건수), fixed: 이 사람에게 고정할 항목 id 목록}]
 * 우선순위가 높은 항목부터 '오늘 배분 건수 + 이번 추가'가 가장 적은 사람에게 한 건씩 준다.
 * 이전 담당자가 참여 중이고 같은 부담이면 그 사람을 먼저 고른다.
 * 반환: { assignments: Map(itemId -> personId), unassigned: [itemId] }
 */
export function distribute(items, people, { useLoad = true } = {}) {
  const state = people.map((person, order) => ({ ...person, order, added: 0,
    base: useLoad ? Math.max(0, Number(person.load) || 0) : 0 }));
  const assignments = new Map();
  const unassigned = [];
  const byId = new Map(state.map(person => [String(person.id), person]));
  for (const person of state) for (const itemId of person.fixed || []) {
    if (assignments.has(String(itemId))) continue;
    assignments.set(String(itemId), String(person.id));
    person.added++;
  }
  const ordered = [...items].filter(item => !assignments.has(String(item.id)))
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  for (const item of ordered) {
    const open = state;
    if (!open.length) { unassigned.push(String(item.id)); continue; }
    const load = person => person.base + person.added;
    const least = Math.min(...open.map(load));
    const tied = open.filter(person => load(person) === least);
    const previous = item.previousId ? byId.get(String(item.previousId)) : null;
    const chosen = previous && tied.includes(previous) ? previous : tied.sort((a, b) => a.order - b.order)[0];
    assignments.set(String(item.id), String(chosen.id));
    chosen.added++;
  }
  return { assignments, unassigned };
}

/** 미리보기에 남아 있는 대상만 같은 콜링자에게 지정한다. */
export function assignPreviewToCaller(assignments, people, callerId) {
  if (!callerId || !people.some(person => String(person.id) === callerId)) return;
  for (const id of assignments.keys()) assignments.set(id, callerId);
}

/** 미리보기 집계: 사람별 추가 건수. */
export function countByPerson(assignments) {
  const counts = new Map();
  for (const personId of assignments.values()) counts.set(personId, (counts.get(personId) || 0) + 1);
  return counts;
}

export function chunk(list, size = 100) {
  const result = [];
  for (let index = 0; index < list.length; index += size) result.push(list.slice(index, index + size));
  return result;
}

/** 한국 시간 날짜 YYYY-MM-DD. */
export function koreaDay(date = new Date(), offsetDays = 0) {
  const shifted = new Date(date.getTime() + 9 * 3600_000 + offsetDays * 86400_000);
  return shifted.toISOString().slice(0, 10);
}

const districtNumber = name => { const match = String(name ?? '').match(/(\d+)\s*구역/) || String(name ?? '').match(/(\d+)/); return match ? Number(match[1]) : Infinity; };
const plain = value => String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/\//g, '·').trim();

/**
 * 콜링팀 단톡방에 보내던 배분 문자.
 * entries: [{ roundCode, district, introducer, target, time, result, notes }]
 * withResults=false(팀장 배분): 인도자/대상자만. true(콜링자): 결과가 있으면 시간대(시)/결과/특이사항까지.
 * 차수 → 구역(번호 순) → 입력 순서로 묶는다.
 */
export function callingMessage({ callerName, entries, withResults = false }) {
  const lines = ['☎️ 콜링 배분 ☎️', '', `${String(callerName ?? '').trim()}/${entries.length}건`];
  const rounds = [...new Set(entries.map(e => String(e.roundCode)))].sort((a, b) => Number(a) - Number(b));
  for (const round of rounds) {
    lines.push('', `✅ ${round}차콜링`);
    const inRound = entries.filter(e => String(e.roundCode) === round);
    const districts = [...new Set(inRound.map(e => e.district || '구역 미지정'))]
      .sort((a, b) => districtNumber(a) - districtNumber(b) || a.localeCompare(b, 'ko'));
    for (const district of districts) {
      const group = inRound.filter(e => (e.district || '구역 미지정') === district);
      lines.push('', `- ${district}(${group.length})`, '인도자/대상자/시간대/결과/특이사항');
      for (const e of group) {
        const parts = [plain(e.introducer), plain(e.target)];
        if (withResults && plain(e.result)) {
          const hour = String(e.time ?? '').match(/^(\d{1,2})/);
          parts.push(hour ? String(Number(hour[1])) : '', plain(e.result));
          if (plain(e.notes)) parts.push(plain(e.notes));
        }
        lines.push(parts.join('/'));
      }
    }
  }
  return lines.join('\n');
}

// Keep each call's own note and round, even when a later call in the same round has no memo.
export function previousNotes(row) {
  const entries = row.roundNotes ?? Object.entries(row.roundResults || {}).map(([code, value]) =>
    ({ code, label: value?.roundLabel, notes: value?.notes }));
  const order = code => code === '001' ? -1 : Number(code) || 0;
  return entries.filter(entry => entry.notes?.trim()).sort((a, b) => order(a.code) - order(b.code))
    .map(entry => ({ label: entry.label || (entry.code === '001' ? '당일콜링' : entry.code + '차'), notes: entry.notes }));
}

export function assignmentChange(row, code, employeeId, reassign = false) {
  if (employeeId != null && row.assignmentDuplicate) throw Error(DUPLICATE_ASSIGNMENT_MESSAGE);
  if (roundDone(row, code)) throw Error('완료한 차수는 배분하거나 취소할 수 없습니다.');
  const pending = pendingRound(row);
  if (employeeId != null && pending && (!reassign || String(code) !== String(pending.code)))
    throw Error('이미 배분된 미진행 건입니다.');
  return { id: row.id, rowVersion: row.rowVersion, roundRevisions: row.roundRevisions || {}, code: String(code),
    ...(employeeId == null ? { remove: true } : { callerEmployeeId: String(employeeId), ...(reassign ? { reassign: true } : {}) }) };
}

// Keep cancellations for one sheet in one version-checked write, even at the 100-change boundary.
export function assignmentBatches(changes) {
  const groups = new Map();
  for (const change of changes) {
    if (!groups.has(change.id)) groups.set(change.id, []);
    groups.get(change.id).push(change);
  }
  const batches = [];
  for (const group of groups.values()) {
    if (!batches.length || batches.at(-1).length + group.length > 100) batches.push([]);
    batches.at(-1).push(...group);
  }
  return batches;
}

// 현재 배분일이 조회 기간에 속하는 대상·차수만 한 번씩 센다. 담당 변경은 해당 행의 이력으로만 표시한다.
export function assignmentEntries(rows, from, to) {
  const items = [];
  const within = time => time && koreaDay(new Date(time)) >= from && koreaDay(new Date(time)) <= to;
  for (const row of rows) {
    for (const round of assignedRounds(row)) {
      if (!within(round.assignedAt)) continue;
      const result = row.roundResults?.[round.code]?.result || row.roundMigrated?.[round.code] || '';
      const hasChanges = (row.archived || []).some(e => e.code === round.code && e.nextCaller);
      items.push({ row, round, time: round.assignedAt, result, state: roundDone(row, round.code) ? 'done' : 'pending', hasChanges });
    }
  }
  return items.sort((a, b) => b.time.localeCompare(a.time));
}

function addAssignment(info, { row, round, state, result }) {
  info.count++;
  info[state].push({ row, task: { roundCode: round.code, done: state === 'done', result: result ? { result } : null } });
}

// 진행 현황은 실제 배분에서 담당자를 찾는다. 이름만 남은 건은 동명이인에게 임의로 합치지 않는다.
export function assignmentProgress(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const { round, state } = entry;
    if (state !== 'done' && state !== 'pending') continue;
    const employeeId = String(round.callerEmployeeId ?? '');
    const name = caller(round);
    const key = employeeId || (round.callerUserId ? 'user:' + round.callerUserId : 'name:' + name);
    if (!groups.has(key)) groups.set(key, { employeeId, name, count: 0, pending: [], done: [] });
    const info = groups.get(key);
    if (!info.name) info.name = name;
    addAssignment(info, entry);
  }
  for (const info of groups.values()) if (!info.name) info.name = '이름 미등록';
  return groups;
}

// 배분 미리보기와 오늘 콜링자별 부하 계산은 선택한 명단을 기준으로 유지한다.
export function teamStatus(people, entries) {
  const result = new Map(people.map(p => [p.id, { name: p.name, count: 0, pending: [], done: [] }]));
  for (const entry of entries) {
    const { round, state } = entry;
    if (state !== 'done' && state !== 'pending') continue;
    const matches = round.callerEmployeeId ? null : people.filter(p => p.name === round.callerName);
    const id = matches ? (matches.length === 1 ? matches[0].id : null) : String(round.callerEmployeeId);
    const info = result.get(id);
    if (info) addAssignment(info, entry);
  }
  return result;
}
