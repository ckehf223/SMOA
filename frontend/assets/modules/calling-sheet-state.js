const text = value => value == null ? '' : String(value);

export const inlineSheetNotes = value => text(value).replace(/\r\n|[\r\n\u2028\u2029]/g, '  ');

// Keep the caret after the inserted spaces when pasting into the middle of a note.
export function flattenNoteInput(event) {
  if (event.isComposing) return;
  const control = event.currentTarget;
  const value = control.value;
  const next = inlineSheetNotes(value);
  if (value === next) return;
  const offset = position => inlineSheetNotes(value.slice(0, position)).length;
  const { selectionStart, selectionEnd, selectionDirection } = control;
  control.value = next;
  control.setSelectionRange?.(offset(selectionStart), offset(selectionEnd), selectionDirection);
}

const owns = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const changes = value => value instanceof Map ? [...value] : [];
const roundCode = value => text(value?.roundCode ?? value?.code);
const statusKey = value => {
  const key = text(value).trim().replace(/\s+/g, '').replace(/콜링$/, '');
  return /^(NEW|신규|0차|0)$/i.test(key) ? '신규' : key;
};
const timestamp = attempt => text(attempt.date).replace(/\D/g, '').padEnd(8, '0')
  + text(attempt.time).split(':').map(part => part.padStart(2, '0')).join('').padEnd(6, '0');

/** Match the Notion formula while assignment changes are awaiting acknowledgement. */
export function notionCallingStatus(row = {}, draft) {
  const rounds = new Map((row.rounds || []).map(round => [text(round.code), round]));
  for (const [code,change] of changes(draft?.rounds)) {
    if (change.remove) rounds.delete(text(code));
    else rounds.set(text(code), change);
  }
  const assigned = [...rounds.entries()].filter(([code,round]) =>
    /^[1-5]$/.test(code) && text(round.callerName).trim());
  return (assigned.reduce((highest,[code]) => Math.max(highest,Number(code)),0)) + '차';
}

/** 저장된 행과 미저장 입력을 합친 표시 상태. 원본 행과 초안은 변경하지 않는다. */
export function callingRowState(row = {}, draft, roundOptions = []) {
  const options = new Map(roundOptions.map(option => [text(option.code), option]));
  const fields = draft?.fields || {};
  const rounds = new Map((row.rounds || []).map(round => [text(round.code), { ...round }]));
  for (const [key, change] of changes(draft?.rounds)) {
    const code = text(key);
    if (change?.remove) rounds.delete(code);
    else if (change) rounds.set(code, { ...rounds.get(code), ...change, code });
  }
  const assignments = [...rounds].filter(([, round]) => !round.remove
    && (text(round.callerName).trim() || round.callerEmployeeId || round.callerUserId))
    .map(([code, round]) => ({ ...round, code, label: options.get(code)?.label || round.label || code,
      callerName: text(round.callerName) }));

  let candidates = Object.entries(row.roundResults || {}).filter(([, attempt]) => attempt)
    .map(([code, attempt]) => ({ ...attempt, roundCode: code }));
  if (row.latestAttempt && !candidates.some(attempt => attempt.id != null && attempt.id === row.latestAttempt.id))
    candidates.push({ ...row.latestAttempt });
  let reset = false;
  const pendingCandidates = new Set();
  for (const [key, attempt] of changes(draft?.attempts)) {
    if (!attempt) continue;
    const code = text(key);
    if (attempt.action === 'reset' || attempt.action === 'edit')
      candidates = candidates.filter(saved => roundCode(saved) !== code);
    if (attempt.action === 'reset') reset = true;
    else {
      const next = { ...attempt, roundCode: code };
      candidates.push(next);
      pendingCandidates.add(next);
    }
  }
  const latest = candidates.map((attempt, index) => ({ attempt, index }))
    .sort((a, b) => timestamp(b.attempt).localeCompare(timestamp(a.attempt)) || b.index - a.index)[0]?.attempt || null;
  if (latest) {
    latest.roundCode = roundCode(latest);
    latest.roundLabel = options.get(latest.roundCode)?.label || latest.roundLabel || latest.roundCode;
  }
  const hasPending = changes(draft?.attempts).length > 0;
  const manual = owns(row,'callResult') && row.latestAttempt && text(row.callResult) !== text(row.latestAttempt.result);
  const result = !hasPending && owns(row,'callResult') ? row.callResult
    : manual && !pendingCandidates.has(latest) ? row.callResult
      : latest ? latest.result : reset ? '' : row.callResult;
  return {
    status: text(owns(fields, 'callStatus') ? fields.callStatus : row.callStatus),
    result: text(owns(fields, 'callResult') ? fields.callResult : result),
    latest,
    assignments,
    dirty: Object.keys(fields).length > 0 || changes(draft?.rounds).length > 0 || changes(draft?.attempts).length > 0,
  };
}

/** 현재 필터·담당자·상태를 우선해 모바일에서 바로 입력할 차수 코드를 고른다. */
export function preferredCallingRound(row, draft, roundOptions = [], { roundCode: selected, callerEmployeeId } = {}) {
  const state = callingRowState(row, draft, roundOptions);
  const available = roundOptions.filter(option => text(option.code));
  const valid = code => available.some(option => text(option.code) === text(code));
  if (text(selected) && valid(selected)) return text(selected);
  const assigned = state.assignments.filter(round => valid(round.code));
  const statusMatch = round => statusKey(round.code) === statusKey(state.status)
    || statusKey(round.label) === statusKey(state.status);
  const caller = text(callerEmployeeId);
  const mine = caller ? assigned.filter(round => text(round.callerEmployeeId) === caller) : [];
  if (mine.length) return (mine.find(statusMatch) || mine.find(round => round.code === state.latest?.roundCode) || mine[0]).code;
  const statusRound = available.find(statusMatch);
  if (statusRound) return text(statusRound.code);
  if (state.latest && valid(state.latest.roundCode)) return state.latest.roundCode;
  return assigned[0]?.code || text(available[0]?.code);
}
