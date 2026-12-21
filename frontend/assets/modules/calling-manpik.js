import { h, toast } from '../js/ui.js';
import { openMessageDialog } from './calling-message-dialog.js';

const value = text => String(text ?? '').trim().replace(/[\r\n|]+/g, ' ') || '-';
const shortDate = date => date ? date.slice(5, 10).replace('-', '/') : '-';
const sex = code => ({ M: '남', F: '여', 남성: '남', 여성: '여' })[code] || code;
const age = text => /^\d+$/.test(value(text)) ? value(text) + '살' : text;

function meetingDateTime({ meetingDate: date, meetingTime: time }) {
  const weekday = date ? '일월화수목금토'[new Date(date).getUTCDay()] : '';
  const [hours, minutes] = (time || '').split(':');
  const clock = hours ? Number(hours) + '시' + (Number(minutes) ? ' ' + Number(minutes) + '분' : '') : '';
  return [date && shortDate(date), weekday, clock].filter(Boolean).join(' ') || '-';
}

export function manpikText(row) {
  const call = row.latestAttempt || {}, details = call.details || {};
  const header = [shortDate(row.foundDate), row.targetName, row.introducerName, sex(row.sexCode), age(row.ageText),
    row.residence, details.schoolWork, details.mbti, row.consultTopic].map(value).join(' | ');
  return [header, '', 'ㅇ 일시: ' + meetingDateTime(details),
    'ㅇ 장소: ' + value(details.preferredPlace), 'ㅇ 콜링자: ' + value(call.caller),
    'ㅇ 특이사항: ' + (call.notes?.trim() || '-')].join('\n');
}

export async function showManpik({ ctx, root, query, day, selection }) {
  const href = '/assets/css/calling-distribute.css';
  if (!document.querySelector('link[href="' + href + '"]')) document.head.append(h('link', { rel: 'stylesheet', href }));
  const url = '/api/programs/' + ctx.programId + '/export/manpik?' + query;
  const rows = selection ? await ctx.api.post(url, Object.fromEntries(selection)) : await ctx.api.get(url);
  if (!root.isConnected) return;
  const messages = rows.map(row => ({ name: row.targetName, text: manpikText(row) }));
  if (selection && messages.length !== selection.size)
    return toast('만픽 결과 또는 조회 범위가 바뀌었습니다. 배분 내역을 다시 조회하세요.', 'warn');
  const host = h('div', { class: 'calling-distribute' });
  root.append(host);
  const dialog = openMessageDialog(host, { title: '만픽 대상자 ' + messages.length + '명', day, messages,
    prefix: '만픽', description: '최신 결과가 만픽 또는 만남픽스인 대상자입니다.',
    emptyText: '조회 조건에 맞는 만픽 대상자가 없습니다.' });
  dialog.addEventListener('close', () => host.remove(), { once: true });
}
