import { preview as noticePreview, HEADERS } from '@daily/activity-notices.js';
import { activityHeaders, collect } from '@daily/daily-area-collect.js';
import type { Row } from '../../types/common';

/** 원문에 남은 전화번호는 화면에 끝 네 자리만 보여준다. */
export const mask = (value: unknown) => String(value ?? '').replace(/(?<!\d)(?:\+82[- ]?10|01[016789])[- ]?\d{3,4}[- ]?\d{4}(?!\d)/gu, phone => '끝 네 자리 ' + phone.replace(/\D/g, '').slice(-4));
export const districtKey = (value: unknown) => String(value ?? '').normalize('NFKC').replace(/\s/g, '').replace(/^(\d+)구역$/, '$1');
export interface Request { region: string; time: boolean; data: Row }

function cells(row: Row) {
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(row)) {
    if (value === null || value === undefined || value === '') continue;
    if (value instanceof Date) values[name] = value.toISOString().slice(0, 10);
    else if (name === '찾기시간' && typeof value === 'number') { const minutes = Math.round(value * 60); values[name] = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0'); }
    else values[name] = String(value);
  }
  return values;
}
/** 구역 일보를 활동자·찾기·업데이트·활동자보고로 바꾼다. 계산은 PC 프로그램과 같은 모듈이 한다. */
export function convertReports(parsed: unknown, districts: Row[], area: Row, context: Row, custom: Row[]) {
  const direct = context.members.filter((member: Row) => !member.district), root = { id: area.regionCode, name: area.regionName, type: '지역', active: true, leaderId: direct.length === 1 ? direct[0].id : '' };
  const nodes = [root, ...districts.map(row => ({ id: 'D:' + row.districtCode, parentId: root.id, name: row.districtName, reportRegion: row.districtName, type: '구역', active: true }))];
  const members = context.members.map((member: Row) => ({ id: member.id, code: member.id, name: member.name, className: member.className, unitId: member.district ? 'D:' + member.district : root.id, status: 'active' }));
  const order = custom.length ? custom : context.members.map((member: Row) => ({ part: area.regionName, district: member.districtName, className: member.className, name: member.name }));
  const original = collect({ organization: { nodes, members }, people: context.people }, parsed, root.id, order, context.policy), rows: Row[] = [], lines = new Map<string, number>(), changes = new Map<Row, Row>(original.cumulativeChanges.map((change: Row) => [change.row, change]));
  function add(sheet: string, district: string, values: Row) { const line = (lines.get(sheet) ?? 1) + 1, change = changes.get(values); lines.set(sheet, line); rows.push({ sheet, line, region: area.regionName, district, values: cells(values), ...(change && { detailDate: change.detailDate, explicitPhone: change.explicitPhone }) }); }
  for (const row of original.activityRows) add('활동자', row[1], Object.fromEntries(activityHeaders.map((key, index) => [key, row[index]])));
  for (const row of original.findingRows) add('찾기', row['  구역'], row);
  for (const row of original.updateRows) add('업데이트', row['  구역'], row);
  return { date: original.date as string, rows, activityDistricts: [...original.activityDistricts], warnings: original.warnings as string[], summary: original.summary as string[] | undefined, activeCount: original.counts.활동자 as number };
}

function noticeDistrict(row: Row, members: Map<string, Row>, districts: Row[]): string {
  const member = members.get(row._key);
  if (member) return member.districtName;
  // 명부에 없는 사람은 [이름, 공지에 적힌 구역]으로만 구분한다.
  let reported: unknown;
  try { [, reported] = JSON.parse(row._key); } catch { /* 구역 확인 필요 */ }
  return districts.find(item => districtKey(item.districtName) === districtKey(reported))?.districtName || '';
}
export async function convertNotice(text: string, date: string, activityKind: string, roster: Row[], districts: Row[]) {
  const members = new Map(roster.map(member => [String(member.id), member])), result = noticePreview({ members: [...members].map(([code, member]) => ({ code, name: member.name, unitId: member.districtName })) }, text, { date, activityKind }), permitted = new Set(districts.map(row => districtKey(row.districtName)));
  for (const match of text.matchAll(/^\s*(\d+구역)\s*[/／]\s*(.+)$/gmu)) if (districtKey(match[1]) !== '0' && !/^이름(?:[/／]|$)/u.test(match[2]) && !permitted.has(districtKey(match[1]))) result.errors.push(match[1] + '은 선택한 지역의 조회 가능한 구역에 없습니다.');
  const keys = new Map<string, string>();
  for (const row of result.activityRows) if (row.회차ID) keys.set(row.회차ID, '');
  await Promise.all([...keys.keys()].map(async raw => { const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw.slice(3)))); keys.set(raw, 'AP-' + [...bytes.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('')); }));
  const rows = result.activityRows.map((row, index) => {
    const district = noticeDistrict(row, members, districts);
    if (!district || !permitted.has(districtKey(district))) result.errors.push(index + 2 + '행 활동자의 구역을 확인하세요.');
    return { sheet: '활동기록', line: index + 2, district, region: districts[0].regionName, values: { ...Object.fromEntries(HEADERS.map(label => [label, row[label] || ''])), 회차ID: keys.get(row.회차ID) || '' } };
  });
  return { rows: result.activityRows as Row[], warnings: result.warnings, errors: [...new Set(result.errors)], data: { date, rows } };
}
export const noticeHeaders = HEADERS.filter(label => label !== '회차ID');
