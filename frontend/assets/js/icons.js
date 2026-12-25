// SMOA 4.0.41 src/ui/app.js의 선 아이콘과 메뉴별 대응.
const paths = {
  refresh: "M20 4v6h-6 M4 20v-6h6 M20 10a8 8 0 0 0-14-3 M4 14a8 8 0 0 0 14 3",
  send: "M22 2 2 10l8 3 3 8 9-19z M10 13 22 2",
  copy: "M9 9h12v12H9z M15 6V3H3v12h3",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  people:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  flow: "M4 5h5v5H4z M15 14h5v5h-5z M9 7h8v7 M14 11l3 3 3-3",
  clock: "M12 8v4l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h8",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z",
  lock: "M5 10h14v11H5z M8 10V6a4 4 0 0 1 8 0v4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  eyeOff: "M3 3l18 18 M10.6 5.1A12 12 0 0 1 12 5c6.5 0 10 7 10 7a19 19 0 0 1-3.1 4.1 M6.1 6.1A21 21 0 0 0 2 12s3.5 7 10 7a13 13 0 0 0 5.9-1.9 M9.9 9.9a3 3 0 0 0 4.2 4.2",
  logout: "M10 17v2H4V5h6v2 M8 12h12 M16 8l4 4-4 4",
  plus: "M12 5v14 M5 12h14",
  download: "M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",
  upload: "M12 16V4 M7 9l5-5 5 5 M4 16v5h16v-5",
  chevron: "M9 5l7 7-7 7",
  search: "M21 21l-6-6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  filter: "M3 4h18l-7 8v7l-4 2v-9z",
  filterLines: "M3 6h18 M6 12h12 M9 18h6",
  sortArrows: "M7 20V4 M3 8l4-4 4 4 M17 4v16 M13 16l4 4 4-4",
  sliders: "M3 6h10 M17 6h4 M3 12h4 M11 12h10 M3 18h10 M17 18h4 M13 4h4v4h-4z M7 10h4v4H7z M13 16h4v4h-4z",
  databaseTable: "M3 5h18v14H3z M3 10h18 M10 10v9",
  calendar: "M4 5h16v15H4z M4 9h16 M8 3v4 M16 3v4",
  textLines: "M4 6h16 M4 10h12 M4 14h16 M4 18h10",
  enumChoice: "M8 11l4 4 4-4 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  sum: "M18 7V4H6l8 8-8 8h12v-3",
  number: "M10 3L7 21 M17 3l-3 18 M4 9h16 M3 15h16",
  close: "M6 6l12 12 M18 6L6 18",
  edit: "M14 4l6 6 M4 20l5-1L21 7l-6-6L3 13z",
  check: "M5 12l4 4L20 5",
  target:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  back: "M15 5l-7 7 7 7",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
};

const programIcons = {
  dashboard: 'grid',
  findingStats: 'clock',
  findingEfficiency: 'target',
  regionData: 'grid',
  memberData: 'people',
  classData: 'people',
  diagnostics: 'activity',
  stagePerformance: 'flow',
  socialingManage: 'people',
  socialingStats: 'grid',
  callingManage: 'clock',
  callingStats: 'grid',
  people: 'people',
  activities: 'activity',
  regionalActivity: 'people',
  stages: 'flow',
  history: 'clock',
  reports: 'file',
  daily: 'file',
  goals: 'target',
  settings: 'settings',
  organization: 'people',
  codes: 'settings',
  telegramSettings: 'send',
  afterAll: 'grid',
  afterOrganizer: 'people',
  afterParticipant: 'activity',
  callingSheet: 'file',
  callingSheetNotion: 'file',
  callingAssign: 'people',
  callingDistribute: 'check',
  dailyEvangelism: 'file',
  districtDailyReport: 'file',
  users: 'people',
  permissions: 'lock',
  programs: 'settings',
  yeobeakApplications: 'file',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name] || paths.file);
  svg.append(path);
  return svg;
}

export function programIcon(id) {
  return icon(Object.hasOwn(programIcons, id) ? programIcons[id] : 'file');
}
