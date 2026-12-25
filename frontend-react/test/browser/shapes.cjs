// 백엔드 소스의 record 선언을 읽어 같은 필드의 가상 응답을 만든다. 서버 응답 필드가 바뀌면 화면 검사도 함께 달라진다.
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '../../../backend/src/main/java/com/smoa');
const records = [];
for (const name of fs.readdirSync(root, { recursive: true })) {
  if (!String(name).endsWith('.java')) continue;
  const text = fs.readFileSync(path.join(root, String(name)), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), file = path.basename(String(name), '.java'), folder = path.dirname(String(name));
  for (const match of text.matchAll(/\brecord\s+(\w+)\s*\(/g)) {
    let depth = 1, end = match.index + match[0].length;
    const start = end;
    while (depth) { const char = text[end++]; if (char === '(') depth++; if (char === ')') depth--; }
    records.push({ name: match[1], file, folder, body: text.slice(start, end - 1) });
  }
}
function split(text) {
  const parts = []; let depth = 0, from = 0;
  for (let index = 0; index < text.length; index++) { const char = text[index]; if ('<('.includes(char)) depth++; else if ('>)'.includes(char)) depth--; else if (char === ',' && !depth) { parts.push(text.slice(from, index)); from = index + 1; } }
  return [...parts, text.slice(from)].map(part => part.trim()).filter(Boolean);
}
function find(type, owner) {
  const [outer, inner] = type.replace(/^com\.smoa\..*?(?=[A-Z])/, '').split('.');
  if (inner) return records.find(record => record.file === outer && record.name === inner);
  return records.find(record => record.file === owner.file && record.name === outer) ?? records.find(record => record.folder === owner.folder && record.name === outer) ?? records.find(record => record.name === outer && record.file === outer);
}

const stages = ['CB', 'MP', 'CA', 'HB', 'HA', 'YD', 'BS', 'SC', 'SD'];
const metrics = ['findings', 'manpik', 'findA', 'habB', 'habA', 'youngTta', 'bokshin', 'cardReceived', 'centerRegistered', 'activities', 'minutes', 'matched'];
const day = '2026-12-22';
const text = {
  regionCode: 'R1', districtCode: 'D1', regionName: '가상지역', districtName: '1구역', district: '1구역', name: '가상활동자', date: day, day, from: '2026-12-19', to: '2026-12-25', previousFrom: '2026-12-12', previousTo: '2026-12-18', asOf: day, anchor: day, label: '가상항목', className: '1B', time: '13:20',
  start: '13:00', end: '15:00', startTime: '13:00', endTime: '15:00', stage: 'CB', stageCode: 'CB', place: '가상역', location: '가상역', weekday: '월', result: '만픽', round: '1', roundLabel: '1차', caller: '가상콜러', status: 'active', phoneLast4: '0000', gender: '여', birthDate: '01.02', period: '2026-12', effectiveDate: day, reason: '가상 사유', job: 'J1', revision: '1',
};
const known = { 'PerformanceService.values': metrics, 'PerformanceService.total': metrics, 'DashboardWorkbench.counts': stages, 'RegionTrendService.total': stages.slice(0, 6), 'RegionTrendService.stages': stages.slice(0, 6), 'DailyWorkAnalysis.groups': ['개인별', '지역별', '구역별', '반별', '시간대별', '일자별'] };

/** 선언 하나를 값으로 바꾼다. empty 이면 목록과 선택 값이 비어 있는 응답이다. */
function build(type, owner, field, options, depth = 0) {
  type = type.trim();
  const generic = /^(\w+(?:\.\w+)*)<(.*)>$/s.exec(type), index = options.index ?? 0;
  if (generic) {
    const [, outer, inner] = generic, args = split(inner);
    if (/List|Set|Collection/.test(outer)) return options.empty && !/^(stages|periods|metrics|cohorts|history|benchmarks)$/.test(field) || depth > 9 ? [] : Array.from({ length: field === 'cohorts' ? 3 : 2 }, (_item, at) => build(args[0], owner, field, { ...options, index: at }, depth + 1));
    if (/Map$/.test(outer)) { const keys = known[`${owner.file}.${field}`] ?? options.keys?.[field] ?? (options.empty ? [] : ['가상1', '가상2']); return Object.fromEntries(keys.map(key => [key, build(args[1], owner, field, options, depth + 1)])); }
  }
  if (/^(int|long|Integer|Long|short|Short)$/.test(type)) return field === 'hour' ? 13 + index : field === 'weekday' ? index + 1 : field === 'status' ? 1 : field === 'total' && options.empty ? 0 : /^[A-Z]/.test(type) && options.empty ? null : options.empty ? 0 : 4 + index;
  if (/^(double|Double|BigDecimal)$/.test(type)) return options.empty ? null : 41.5 + index;
  if (/^boolean$/i.test(type)) return /^(writable|canApply|assigned|canWrite)$/.test(field);
  if (/\[\]$/.test(type)) return [3, 2, 1, 0, 0, 0, 0, 0, 0];
  if (type === 'LocalDate') { if (options.index && ['from', 'to'].includes(field)) return field === 'from' ? '2026-12-12' : '2026-12-18'; if (options.index && ['date', 'day'].includes(field)) return '2026-12-2' + (2 + index); return text[field] && /^\d{4}-/.test(text[field]) ? text[field] : day; }
  if (type === 'LocalTime') return text[field] ?? '13:00';
  if (/^(LocalDateTime|Instant)$/.test(type)) return day + 'T13:00:00';
  if (type === 'YearMonth') return '2026-12';
  if (type === 'String') { const again = { ...(index && { districtCode: 'D' + (index + 1), callers: '가상콜러' + (index + 1), recordedResults: '부재', role: '가상역할' + (index + 1), time: '14:20' }), selection: '가상구역|' + (index + 1), sourceUrls: 'https://example.invalid/' + (index + 1), round: String(index + 1), from: index ? '2026-12-12' : text.from, to: index ? '2026-12-18' : text.to }; if (again[field]) return again[field]; } if (type === 'String') return field === 'districtCode' ? 'D' + (index + 1) : /^(id|key|code|value)$|Id$/.test(field) ? String(index + 1) : /At$/.test(field) ? day + 'T13:00:00' : /Date$/.test(field) ? day : text[field] !== undefined ? (['name', 'label', 'text', 'place', 'location'].includes(field) ? text[field] + (index + 1) : field === 'stage' || field === 'stageCode' ? stages[index] : field === 'className' ? index + 1 + 'B' : field === 'district' || field === 'districtName' ? index + 1 + '구역' : text[field]) : options.empty ? '' : '가상' + field + (index ? index + 1 : '');
  const record = find(type, owner);
  if (!record) return type === 'JsonNode' || type === 'Object' ? null : type === 'Role' ? 'organizer' : type === 'ScopeType' ? 'ALL' : type;
  if (depth > 10) return null;
  const body = {};
  for (const part of split(record.body)) {
    if (part.includes('@JsonIgnore') || part.includes('.JsonIgnore')) continue;
    const plain = part.replace(/@[\w.]+(\((?:[^()]|\([^()]*\))*\))?\s*/g, '').trim(), at = plain.lastIndexOf(' '), name = plain.slice(at + 1).trim(), value = build(plain.slice(0, at), record, name, options, depth + 1);
    if (part.includes('JsonUnwrapped')) Object.assign(body, value); else body[name] = value;
  }
  return body;
}
const shape = (name, options = {}) => { const [file, record] = name.split('.'), found = records.find(item => item.file === file && item.name === (record ?? file)); if (!found) throw new Error('record 없음: ' + name); return build(found.name, found, '', options); };
module.exports = { shape, stages, metrics, day };
