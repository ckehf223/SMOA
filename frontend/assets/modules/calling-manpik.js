import { h, toast } from '../js/ui.js';
import { samdongActions } from './calling-samdong.js';
import { openMessageDialog } from './calling-message-dialog.js';
import { isManpikResult } from './calling-distribute-model.js';

const value = text => String(text ?? '').trim().replace(/[\r\n|]+/g, ' ') || '-';
const shortDate = date => date ? date.slice(5, 10).replace('-', '/') : '-';
export const sexLabel = code => ({ MM: '남', FM: '여', M: '남', F: '여', 남성: '남', 여성: '여' })[code] || code;
const age = text => /^\d+$/.test(value(text)) ? value(text) + '살' : text;

function meetingDateTime({ meetingDate: date, meetingTime: time }) {
  const weekday = date ? '일월화수목금토'[new Date(date).getUTCDay()] : '';
  const [hours, minutes] = (time || '').split(':');
  const clock = hours ? Number(hours) + '시' + (Number(minutes) ? ' ' + Number(minutes) + '분' : '') : '';
  return [date && shortDate(date) + '(' + weekday + ')', clock].filter(Boolean).join(' ') || '-';
}

export function manpikText(row, { availableOnly = false } = {}) {
  const call = row.latestAttempt || {}, details = call.details || {};
  const available = item => !availableOnly || item !== '-';
  const header = [shortDate(row.foundDate), row.targetName, row.introducerName, sexLabel(row.sexCode), age(row.ageText),
    row.residence, details.schoolWork, details.mbti, row.consultTopic].map(value).filter(available).join(' | ');
  const lines = [['일시', meetingDateTime(details)], ['장소', value(details.preferredPlace)],
    ['콜링자', value(row.assignedCallerName?.trim() || call.caller)], ['특이사항', call.notes?.trim() || '-']]
    .filter(([, item]) => available(item)).map(([label, item]) => 'ㅇ ' + label + ': ' + item);
  return [header, lines.join('\n')].filter(Boolean).join('\n\n');
}

// A manual preview always belongs to the selected assignment, even if a later call exists.
export function assignmentText(row, round, draft) {
  const call = draft || row.roundResults?.[round.code] || {};
  return manpikText({ ...row, assignedCallerName: round.callerName, latestAttempt: call }, { availableOnly: true });
}

export function showAssignmentText(root, day, row, round, draft, ctx, useExport = false) {
  const stored = row.roundResults?.[round.code];
  if (!isManpikResult(stored?.result || row.roundMigrated?.[round.code])
      || (draft && !isManpikResult(draft.result))) return;
  const text = assignmentText(row, round, draft);
  const message = (details, introducerName) => assignmentText({ ...row, introducerName }, round, { ...(draft || stored), details });
  return openMessageDialog(root, { title: '만픽 추출', day, prefix: '만픽',
    description: round.code + '차 · 입력된 정보만 표시합니다.',
    messages: [{ name: row.targetName, text, actions: preview => samdongActions(ctx, row, {
      preview, caller: round.callerName?.trim() || (draft || stored)?.caller,
      roundCode: String(round.code), stored, details: (draft || stored)?.details, useExport, message
    }) }] });
}

export async function showManpik({ ctx, root, query, day, selection }) {
  const href = '/assets/css/calling-distribute.css';
  if (!document.querySelector('link[href="' + href + '"]')) document.head.append(h('link', { rel: 'stylesheet', href }));
  const url = '/api/programs/' + ctx.programId + '/export/manpik?' + query;
  const rows = selection ? await ctx.api.post(url, Object.fromEntries(selection)) : await ctx.api.get(url);
  if (!root.isConnected) return;
  const messages = rows.map(row => ({ name: row.targetName, text: manpikText(row),
    actions: preview => samdongActions(ctx, row, {
      preview, caller: row.assignedCallerName?.trim() || row.latestAttempt?.caller,
      stored: row.latestAttempt, details: row.latestAttempt?.details, useExport: true,
      message: (details, introducerName) => manpikText({ ...row, introducerName, latestAttempt: { ...row.latestAttempt, details } })
    }) }));
  if (selection && messages.length !== selection.size)
    return toast('만픽 결과 또는 조회 범위가 바뀌었습니다. 배분 내역을 다시 조회하세요.', 'warn');
  const host = h('div', { class: 'calling-distribute' });
  root.append(host);
  const dialog = openMessageDialog(host, { title: '만픽 대상자 ' + messages.length + '명', day, messages,
    prefix: '만픽', description: '최신 결과가 만픽 또는 만남픽스인 대상자입니다.',
    emptyText: '조회 조건에 맞는 만픽 대상자가 없습니다.' });
  dialog.addEventListener('close', () => host.remove(), { once: true });
}
