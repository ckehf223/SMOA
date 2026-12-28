// 화면 열림 확인용 가상 자료. 실제 이름·연락처를 넣지 않는다.
const fs = require('node:fs'), path = require('node:path');
const { shape, stages, day } = require('./shapes.cjs');
const ids = [...fs.readFileSync(path.join(__dirname, '../../src/pages/registry.ts'), 'utf8').matchAll(/^ {2}(\w+): lazy/gm)].map(match => match[1]);
const grant = { access: true, read: true, write: true, export: true };
const districts = [{ regionCode: 'R1', regionName: '가상지역', districtCode: 'D1', districtName: '1구역', name: '1구역' }, { regionCode: 'R1', regionName: '가상지역', districtCode: 'D2', districtName: '2구역', name: '2구역' }];
const plainDistricts = districts.map(({ name, ...row }) => row);
// 메뉴 이름·분류·모듈은 서버 등록값(application.yml)을 그대로 읽는다.
const yml = require('fs').readFileSync(require('path').join(__dirname, '../../../backend/src/main/resources/application.yml'), 'utf8');
const registered = programId => {
  const block = yml.split(/\n\s+- program-id: /).find(part => part.split(/\r?\n/)[0].trim() === programId) ?? '';
  const read = key => (new RegExp('\\n\\s+' + key + ': *(.+)').exec(block)?.[1] ?? '').trim().replace(/^"|"$/g, '');
  return { name: read('name') || programId, group: read('group'), page: read('page'), module: read('module') };
};
const me = {
  menuFavorites: [],
  accountId: 'test', username: 'test', displayName: '가상 사용자', pkg: { packageId: '1', name: '전체' }, packageActive: true, admin: true, noMenu: false,
  menus: ids.map((programId, sortOrder) => ({ programId, ...registered(programId), actions: ['access', 'read', 'write', 'export'], sortOrder })), menuGroups: [],
  permissions: Object.fromEntries(ids.map(id => [id, grant])), dataScope: { type: 'ALL', districts: [] }, actionScopes: {}, passwordChangeRequired: false,
};
const codes = [['CB', '찾B'], ['MP', '만픽'], ['CA', '찾A'], ['HB', '합B'], ['HA', '합A'], ['YD', '영따'], ['BS', '복음방 신규']].map(([value, label]) => ({ value, label, active: true }));
const rounds = [['001', '당일콜링'], ['002', '1차'], ['003', '2차'], ['004', '3차']].map(([code, label]) => ({ code, label }));
const list = (options, count, make) => options.empty ? [] : Array.from({ length: count }, (_item, index) => make(index));
const paged = (options, count, make) => { const items = list(options, count, make); return { items, total: items.length, page: 1, size: 50, offset: 0, limit: 50 }; };

const person = index => ({ id: String(index + 1), code: 'P' + index, name: '가상대상' + (index + 1), gender: '여', age: 24, ageAsOf: day, foundDate: day, foundTime: '13:20', dateUnknown: false, classification1: '개척', classification2: '노방', place: '가상역 앞', tool: '설문', residence: '가상동', teacher: '', reason: '', worker: '', introducerId: '1', introducerCode: '1', introducerName: '가상활동자', introducerOrg: '1구역', className: '1B', employment: '직장인', notes: '긴 메모가 들어가도 줄바꿈되는지 확인합니다.', custom: {}, manpikDate: '', regionCode: 'R1', districtCode: 'D1', stageId: 'CB', status: index ? 'dropped' : 'active', dropoutDate: '', deleted: false, rowVersion: 1, phoneLast4: '0000' });
const activity = index => ({ id: String(index + 1), code: 'A' + index, date: day, startTime: '13:00', endTime: '15:30', minutes: 150, classification2: '노방', sessionKey: 'S1', workerId: '1', workerCode: '1', worker: '가상활동자', className: '1B', place: '가상역', type: '적극적 활동', memo: '메모', regionCode: 'R1', districtCode: 'D1', deleted: false, rowVersion: 1 });
const sheetRow = index => ({
  id: String(index + 1), targetId: null, callStatus: index ? 'DONE' : 'NEW', foundDate: day, callResult: index ? '만픽' : '', targetName: '가상대상' + (index + 1), introducerId: '1', introducerName: '가상활동자', regionCode: 'R1', districtCode: 'D1', sexCode: '여', ageText: '24', residence: '가상동', preferredPlace: '가상역', notes: '특이사항 예시', consultTopic: '진로', manpikConfirmedAt: null, manpikInfo: '', assignedUserId: null, assignedUserName: '', phoneLast4: '0000', phone: '', applicationRemarks: '', hasPhone: true,
  rounds: [['001', '당일콜링'], ['1', '1차']].map(([code, label]) => ({ code, label, callerUserId: null, callerEmployeeId: '1', callerName: '가상콜러', assignedAt: day + 'T10:00:00' })), roundResults: index ? { '001': { id: '9', roundCode: '001', roundLabel: '당일콜링', rowVersion: '1', date: day, time: '13:00', caller: '가상콜러', result: '만픽', notes: '' } } : {}, correctableRounds: [], roundNotes: [], roundRevisions: { '001': 'r' }, roundAttemptCounts: { '001': index }, attemptCount: index, rowVersion: 1, deleted: false, createdAt: day + 'T10:00:00', updatedAt: day + 'T10:00:00',
});
// 배분 내역: 첫 건은 미완료, 둘째 건은 만픽으로 완료했다.
const assignedRow = index => ({ ...sheetRow(index), manpikRound: index ? '1' : '', archived: index ? [{ code: '1', callerName: '가상이전', nextCaller: '가상콜러' }] : [], rounds: [{ code: '1', label: '1차', callerUserId: null, callerEmployeeId: '1', callerName: '가상콜러', assignedAt: '2026-12-23T01:00:00Z' }],
  roundResults: index ? { 1: { id: '9', roundCode: '1', roundLabel: '1차', rowVersion: '1', date: '2026-12-23', time: '13:00', caller: '가상콜러', result: '만픽', notes: '결과 메모', details: { meetingDate: '2026-12-24', meetingTime: '19:30', preferredPlace: '가상역', schoolWork: '직장인', mbti: 'INFP' } } } : {}, correctableRounds: index ? ['1'] : [] });
const sheetOptions = notion => ({
  districts: districts.map(({ regionCode, districtCode, name }) => ({ regionCode, districtCode, name })), unassignedAllowed: true, rounds, defaultRounds: rounds.slice(0, 3), statuses: ['NEW', 'DONE'], results: ['만픽', '부재', '거절'], resultCodes: ['부재', '거절', '재콜링 요청', '만픽'], resultColors: { 부재: 'orange', 만픽: 'purple' }, assignmentOnly: false, canWrite: true, canDelete: true, today: '2026-12-23', myMember: { id: '1', name: '가상활동자' }, canExport: true, sortKeys: ['foundDate', 'targetName', 'updatedAt'], fields: [], accounts: [], contactKeyAvailable: true, roundResultsEnabled: true, canRecordAttempts: true, defaultCaller: '가상 사용자', roundResultsPreview: false, ...(notion && { propertyOptions: { source: '', verifiedAt: day, properties: {} } }),
});
const member = index => ({ id: String(index + 1), code: 'M' + index, name: '가상활동자' + (index + 1), regionCode: 'R1', districtCode: 'D1', regionName: '가상지역', districtName: '1구역', className: '1B', classLabel: '1반', title: 'T1', job: 'J1', effectiveFrom: '20260101', effectiveTo: '99991231', version: '1' });
const code = (groupCode, value, name, sortOrder) => ({ groupCode, code: value, name, sortOrder, useInd: 'Y', aliasesJson: '[]', version: '1' });
const memberCodes = [code('PS01', 'T1', '구역원', 1), code('PS02', '1B', '1반', 1), code('PS03', 'J1', '직장인', 1)];
const goalValues = value => Object.fromEntries(stages.map(key => [key, value]));
const goalRow = { id: '1', regionCode: 'R1', districtCode: 'D1', regionName: '가상지역', districtName: '1구역', goalType: 'D', className: '', classLabel: null, version: '1', from: '2026-12-01', to: '2026-12-31', periodUnit: 'month', periodLabel: '2026년 12월' };
const regional = index => ({ id: String(index + 1), memberId: String(index + 1), memberName: '가상활동자' + (index + 1), className: '1반', month: '2026-12', date: '2026-12-23', status: index + 1, statusCode: 'AT' + (index + 1), statusName: ['적극', '소극'][index], regionCode: 'R1', districtCode: 'D1', regionName: '가상지역', districtName: '1구역', version: '1', editable: true });
const social = index => ({ id: String(index + 1), programId: '1', programName: '가상모임', date: day, month: '2026-12', name: '가상대상' + (index + 1), introducerName: '가상활동자', regionCode: 'R1', districtCode: 'D1', regionName: '가상지역', districtName: '1구역', status: index ? 'converted' : 'pending', convertedAt: null, total: 5, pending: 3, converted: 2 });
const packages = [{ ...shape('Views.PackageView', { empty: true }), packageId: '1', name: '전체', active: true, superAdmin: true, permissions: { dashboard: grant }, dataScope: { type: 'ALL', districts: [] }, accountCount: 1 }];
const programs = ids.map((programId, sortOrder) => ({ programId, name: programId, group: '업무', category: 'BUSINESS', pagePath: '/' + programId, moduleId: programId, actions: ['access', 'read', 'write', 'export'], superAdminOnly: false, active: true, sortOrder, moduleConnected: true }));

const program = suffix => new RegExp('^/api/programs/[^/]+' + suffix + '$');
const routes = [
  ['/api/auth/me', () => me], ['/api/auth/calendar', () => ({ weekStart: 6, today: '2026-12-23' })], ['/api/auth/csrf', () => ({ headerName: 'X-CSRF-TOKEN', token: 't' })], ['/api/auth/otp-policy', () => ({ required: false })],
  ['/api/programs/people/options', () => ({ canonicalPeopleReadOnly: true, stages: codes.map(row => row.value), stageItems: codes, statuses: ['active', 'dropped'], codes: { classification1: [{ value: '개척', label: '개척', active: true }], classification2: [{ value: '노방', label: '노방', active: true }] }, districts })],
  ['/api/programs/activities/options', () => ({ districts, timeSegmentsOnly: true })], ['/api/programs/history/options', () => ({ districts })],
  ['/api/programs/people/page', o => paged(o, 2, person)], ['/api/programs/activities/page', o => paged(o, 2, activity)], ['/api/programs/activities/summary', o => ({ total: o.empty ? 0 : 2, timeSegments: { count: 2, minutes: 300, missingTimeCount: 0 } })], ['/api/programs/history/page', o => shape('RecordRepository.HistoryPage', o)],
  [/calling(Manage|Stats)\/options$/, () => ({ ...shape('CallingService.Options'), rounds: rounds.map(({ code, label }) => ({ value: code, label })), results: ['만픽', '부재'], districts, today: '2026-12-23', weekStart: 6 })],
  [/callingManage\/page$/, o => ({ ...shape('CallingService.Page', o), total: o.empty ? 0 : 2 })], [/calling(Manage|Stats)\/summary$/, o => shape('CallingStatistics.Summary', o)],
  [/calling(Sheet|SheetNotion|Assign|Distribute)\/options$/, (_o, pathname) => sheetOptions(pathname.includes('Notion'))], [/calling(Sheet|SheetNotion|Assign|Distribute)\/worksheet$/, o => ({ ...paged(o, 2, sheetRow), sort: 'foundDate', dir: 'desc' })],
  [/calling\w+\/(notion\/)?result-options$/, () => ({ options: ['부재','거절','재콜링 요청','만픽'], resultColors: { 부재:'orange', 만픽:'purple' } })],
  [/\/notion\/view-order$/, () => ({ revision: 'default', keys: [] })],
  [/calling\w+\/members$/, o => list(o, 2, member)], [/callingSheet\w*\/items\/\d+$/, () => ({ item: sheetRow(0), ...sheetRow(0) })], [/\/items\/\d+\/worksheet$/, () => ({ item: sheetRow(0) })], [/\/items\/\d+\/attempts$/, () => []], [/\/notion\/views$/, () => ({ revision: '0'.repeat(64), views: [], writable: true })], [/result-options$/, () => ({ revision: '0'.repeat(64), options: ['부재', '거절', '재콜링 요청', '만픽'], writable: false })],
  [/callingAssign\/assignments$/, o => paged(o, 2, assignedRow)], [/callingAssign\/assignments\/history$/, () => [{ callerName: '가상이전', assignedAt: day + 'T01:00:00Z', endedAt: day + 'T02:00:00Z', nextCaller: '가상콜러' }, { callerName: '가상취소', assignedAt: day + 'T00:00:00Z', endedAt: day + 'T00:30:00Z', nextCaller: '' }]], [/callingAssign\/assignments\/defaults$/, () => ({ ids: [], members: [] })], [/callingDistribute\/result-message$/, () => []], [/column-values$/, () => ({ items: [], hasMore: false })],
  [/after(All|Organizer|Participant)\/options$/, () => ({ ...shape('AfterReportData.Options'), districts: districts.map(row => ({ ...row, label: row.name })), slots: ['오전', '오후'], locations: ['가상역'], organizerChecks: ['점검 1', '점검 2'], participantChecks: ['점검 1', '점검 2'] })],
  [/after\w+\/page$/, (o, pathname) => {
    const data = shape('AfterReportData.Page', o);
    for (const row of data.items) row.role = pathname.includes('Organizer') ? 'ORGANIZER' : 'PARTICIPANT';
    return { ...data, page: 1, size: 25, total: data.items.length };
  }], [/after\w+\/analysis$/, o => shape('AfterReportData.Analysis', o)],
  ['/api/admin/after-telegram', () => ({ sendTime: '22:00', commentLimit: 3, today: '2026-12-23', processedToday: false, available: false })], ['/api/admin/after-telegram/preview', (o, _p, params) => ({ ...shape('DailyActivity.Summary', o), day: params.get('day') })],
  [/(yeobeakApplications|applicationReview)\/page$/, o => ({ ...shape('YeobeakApplicationService.Page', o), page: 1, size: 25, total: o.empty ? 0 : 2 })],
  ['/api/programs/dashboard/data/summary', o => shape('AnalyticsService.Dashboard', o)], ['/api/programs/dashboard/data/workbench', o => shape('DashboardWorkbench.Result', o)],
  ['/api/programs/findingStats/data/summary', o => shape('FindingAnalysis.Summary', o)], ['/api/programs/diagnostics/data/summary', o => shape('DiagnosticsAnalysis.Summary', o)], ['/api/programs/diagnostics/data/venue', o => shape('VenueActivityAnalysis.Result', o)],
  [program('/data/filter-options'), () => ({ ...shape('ReportFilterOptions.Choices'), districts: districts.map(row => ({ ...row, name: row.regionName + ' / ' + row.districtName })), weekStart: 6 })], ['/api/programs/stages/data/options', () => districts], ['/api/programs/stages/data/stage-codes', () => codes], ['/api/programs/stages/data/period', o => shape('StageFlowService.Period', o)],
  [program('/data/growth'), o => shape('PerformanceService.Growth', o)], [program('/data/strength'), o => shape('StageStrengthService.Summary', o)], [program('/data/full-time'), o => shape('MemberHistoryService.FullTime', o)], [program('/data/finding-detail'), o => shape('MemberHistoryService.FindingDetail', o)], [program('/data/weekly-trend'), o => shape('RegionTrendService.Trend', o)],
  ['/api/programs/stagePerformance/data/strength-basis', o => ({ ...shape('StageStrengthService.Basis', o), page: 1, size: 50, total: o.empty ? 0 : 2 })],
  ['/api/programs/regionData/data/overview', o => { const result = shape('RegionDataService.Result', o); return { ...result, districts, total: { ...result.total, regionCode: null, districtCode: null } }; }], [/(memberData|classData|stagePerformance)\/data\/summary$/, o => shape('PerformanceService.Overview', o)],
  ['/api/programs/organization/data/list', o => ({ regions: [{ regionCode: 'R1', name: '가상지역', active: true }], districts, members: list(o, 2, member), memberCodes })], ['/api/programs/codes/data/list', o => ({ groups: [{ code: 'PS02', name: '반', useInd: 'Y' }], items: list(o, 1, () => memberCodes[1]) })],
  ['/api/programs/goals/data/list', o => ({ items: list(o, 1, () => ({ ...goalRow, stageId: 'CB', stageName: '찾B', target: 10, actual: 4, shortfall: 6, rate: 40 })), periods: list(o, 1, () => ({ ...goalRow, targets: goalValues(10), actuals: goalValues(4) })), districts, stages: codes.map(({ value, label }) => ({ code: value, name: label, useInd: 'Y' })), classes: ['1B'], classOptions: { '1B': '1반' }, targetLimit: 99999 })],
  ['/api/programs/regionalActivity/data/list', o => ({ items: list(o, 2, regional), counts: [{ status: 1, statusName: '적극', total: 1 }, { status: 2, statusName: '소극', total: 1 }], districts, today: '2026-12-23', date: '2026-12-23' })], ['/api/programs/regionalActivity/data/roster-rules', () => ({ excludedText: '', aliasesText: '', revision: '', writable: true })],
  [/socialingManage\/data\/list$/, o => ({ programs: [{ id: '1', name: '가상모임', useInd: 'Y', aliasesJson: '[]' }], items: list(o, 2, social), total: o.empty ? 0 : 2, converted: o.empty ? 0 : 1, pending: o.empty ? 0 : 1, districts: plainDistricts })], [/socialingStats\/data\/list$/, o => ({ programs: [{ id: '1', name: '가상모임', useInd: 'Y' }], items: list(o, 1, social), total: o.empty ? 0 : 5, converted: o.empty ? 0 : 2, pending: o.empty ? 0 : 3, districts: plainDistricts })],
  ['/api/programs/settings/data/week-start', () => ({ weekStart: 6, revision: '1', writable: true })], ['/api/programs/settings/data/qualification', () => ({ ...shape('QualificationService.Settings'), writable: true })],
  ['/api/programs/dailyEvangelism/data/context', o => ({ ...shape('DailyEvangelismData.Context', o), districts })], ['/api/programs/dailyEvangelism/data/confirmations', () => ({ regions: [] })], ['/api/programs/dailyEvangelism/data/summary', o => shape('DailyEvangelismData.Summary', o)],
  ['/api/programs/districtDailyReport/data/report', o => ({ ...shape('DistrictDailyReportData.Report', { ...o, keys: { day: ['findB', 'findA', 'hapB', 'yukTta', 'youngTta', 'gospelNew', 'gospelHolding'], week: ['findB', 'findA', 'yukTta'], month: ['findB', 'findA', 'yukTta'], findBManpik: ['findB', 'manpik'], findAHapB: ['findA', 'hapB'] } }), districts })],
  ['/api/programs/reports/templates', () => ['pc-organization', 'pc-member', 'pc-activity', 'pc-finding', 'clean-input', 'timed-input'].map(id => ({ id, name: id }))], ['/api/programs/daily/workbook/settings', () => ({ layouts: {}, order: [], revision: '', hasOrder: true, writable: true })], ['/api/programs/daily/analysis', o => shape('DailyWorkAnalysis.Summary', o)],
  ['/api/admin/accounts', o => list(o, 1, () => ({ ...shape('Views.AccountView'), id: '1', username: 'test', displayName: '가상 사용자', packageId: '1', packageName: '전체', active: true, packageIds: ['1'], packages: [{ packageId: '1', name: '전체' }] }))], ['/api/admin/packages', () => packages], ['/api/admin/programs', () => programs], ['/api/admin/modules', () => [{ moduleId: 'people', title: '대상자' }]],
  ['/api/admin/reference', () => ({ regions: [{ regionCode: 'R1', name: '가상지역', active: true }], districts: districts.map(row => ({ ...row, active: true })), classGroups: [{ regionCode: 'R1', classCode: '1B', name: '1반', districts: [{ regionCode: 'R1', districtCode: 'D1' }] }] })], ['/api/admin/menu-layout', () => ({ revision: '1', groups: [{ path: '업무', sortOrder: 1 }], placements: ids.map((programId, sortOrder) => ({ programId, group: '업무', sortOrder })) })],
  ['/api/programs/activities/time-segments/members', () => [member(0), member(1)]], [/activities\/time-segments\/\d+$/, () => ({ ...activity(0), employeeId: '1', employeeName: '가상활동자' })],
  [/people\/items\/\d+$/, () => ({ ...person(0), registeredDate: day, hasPhone: true, deleted: false, createdAt: day + 'T10:00:00', updatedAt: day + 'T10:00:00' })], [/people\/items\/\d+\/deletion$/, () => ({ deleted: false, revision: '1', linked: { 콜링: 1 }, pendingDrafts: 0 })],
  [/target-editor\/options$/, () => ({ districts, stages: codes.map(({ value, label }) => ({ code: value, name: label })), type1: [{ code: 'A1', name: '개척' }], type2: [{ code: 'B1', name: '노방' }], genders: [{ code: 'F', name: '여' }], members: [{ id: '1', name: '가상활동자1', className: '1반' }] })],
  [/target-editor\/items\/\d+$/, () => ({ id: '1', name: '가상대상1', employeeId: '1', stageCode: 'CB', findDate: day, foundTime: '13:20', gender: 'F', type1: 'A1', type2: 'B1', phoneLast4: '0000', failDate: '', revision: '1', regionCode: 'R1', districtCode: 'D1' })],
  [/(yeobeakApplications|applicationReview)\/entry-options$/, o => shape('ApplicationManagementService.Options', o)], [/(yeobeakApplications|applicationReview)\/items\/[^/]+$/, o => shape('YeobeakApplicationService.Detail', o)],
  [/items\/[^/]+\/management$/, o => shape('ApplicationManagementService.State', o)], [/items\/[^/]+\/qualification$/, o => ({ ...shape('QualificationService.View', o), applicationId: '1' })], [/items\/[^/]+\/resubmission$/, o => shape('ApplicationResubmissionService.View', o)],
  ['/api/programs/dailyEvangelism/data/text-report', o => shape('DailyReportTextService.Report', o)], ['/api/programs/dailyEvangelism/data/deletion-requests', o => list(o, 2, index => ({ ...shape('DailyDeletionData.View', o), id: String(index + 1) }))],
  // 실제 서버에는 이 주소가 없다.
  ['/api/programs/stages/options', () => undefined], [program('/options'), () => districts],
];
/** 선언에 없는 요청은 undefined 를 돌려줘 검사에서 드러나게 한다. */
function respond(pathname, params, options = {}) {
  for (const [key, make] of routes) if (typeof key === 'string' ? key === pathname : key.test(pathname)) return make(options, pathname, params);
  return undefined;
}
module.exports = { respond, me };
