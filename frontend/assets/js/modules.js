// 프론트 모듈 등록 위치. 서버의 ModulesConfig(backend)에 등록된 moduleId 와 같은 키를 쓴다.
// 새 모듈을 붙이려면: (1) backend ModulesConfig 에 모듈 Bean 등록 (2) 여기에 키와 스크립트 경로 추가
// (3) frontend/assets/modules/<id>.js 에서 mount(context) 를 export. 절차는 docs/MODULE_INTEGRATION_GUIDE.md.
// 같은 업무의 다른 보기(callingSheetNotion)는 원본 서버 프로그램의 페이지와 권한을 사용한다.
export const MODULES = {
  identity: '/assets/modules/identity.js',
  analytics: '/assets/modules/analytics.js',
  records: '/assets/modules/records.js',
  afterReport: '/assets/modules/after-report.js',
  dailyEvangelism: '/assets/modules/daily-evangelism.js',
  yeobeakApplications: '/assets/modules/yeobeak-applications.js',
  districtDailyReport: '/assets/modules/district-daily-report.js',
  socialing: '/assets/modules/socialing.js',
  calling: '/assets/modules/calling.js',
  callingSheet: '/assets/modules/calling-sheet.js',
  callingSheetNotion: '/assets/modules/calling-sheet-notion.js',
  imports: '/assets/modules/imports.js',
  goals: '/assets/modules/goals.js',
  organization: '/assets/modules/organization.js',
};
