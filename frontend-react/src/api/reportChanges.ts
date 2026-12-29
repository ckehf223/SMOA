// 업무 탭별 조회 캐시는 서로 분리되어 있다. 저장에 성공했을 때 관련 메뉴와 저장 시점만 공유한다.
// 입력값, 검색 조건, 레코드 번호는 보관하지 않는다.
const changes = new Map<string, number>();
const reports = ['dashboard', 'regionData', 'memberData', 'classData', 'stagePerformance', 'findingEfficiency',
  'findingStats', 'stages', 'diagnostics', 'history', 'districtDailyReport'];
const applications = ['yeobeakApplications', 'applicationReview'];
const records = ['people', 'dailyEvangelism', 'regionalActivity'];
const calls = ['callingManage', 'callingStats', 'callingSheet', 'callingSheetNotion', 'callingAssign', 'callingDistribute'];
const activities = ['afterAll', 'afterOrganizer', 'afterParticipant', 'activities'];
const related: Record<string,string[]> = {
  ...Object.fromEntries(applications.map(id => [id, [...applications, ...records, ...calls, ...reports]])),
  ...Object.fromEntries(records.map(id => [id, [...records, ...applications, ...calls, ...reports]])),
  ...Object.fromEntries(activities.map(id => [id, [...activities, ...records, ...reports]])),
  ...Object.fromEntries(calls.map(id => [id, [...calls, 'people', 'history']])),
  goals: reports, daily: [...activities, ...reports, ...records],
  socialingManage: ['socialingStats'], settings: applications,
};

export function recordSave(url: string) {
  const path = url.split('?')[0];
  const program = path.match(/^\/api\/programs\/(\w+)\//)?.[1];
  const now = Date.now();
  if (path.startsWith('/api/admin/')) changes.set('admin', now);
  if (!program || /\/(?:preview|preview-text|inspect|context|export)(?:\/|$)/.test(path)) return;
  if (path.endsWith('/settings/data/week-start')) changes.set('calendar', now);
  if (program === 'organization' || program === 'codes') changes.set('reference', now);
  changes.set(program, now);
  for (const target of related[program] ?? []) changes.set(target, now);
}

export function changedSince(url: string | null, readAt: number, options = false) {
  if (!url || !readAt) return false;
  const newer = (id: string) => (changes.get(id) ?? 0) >= readAt;
  if (url === '/api/auth/calendar') return newer('calendar');
  if (url.startsWith('/api/admin/')) return newer('admin') || newer('reference');
  const program = url.match(/^\/api\/programs\/(\w+)\//)?.[1];
  return !!program && (newer('reference') || (!options && newer(program)));
}
