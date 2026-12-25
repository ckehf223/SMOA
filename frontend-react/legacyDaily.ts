import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * 일보 변환 규칙은 PC 프로그램과 같은 원본(server/legacy)을 쓴다.
 * backend/build.gradle 의 processResources 와 같은 치환으로 브라우저 모듈을 만든다. 규칙을 바꾸면 두 곳을 함께 고친다.
 */
const PREFIX = '@daily/', VIRTUAL = '\0smoa-daily:';
const file = (path: string) => fileURLToPath(new URL('../' + path, import.meta.url));
const common = (line: string) => line.replace('const M = require("./model.cjs");', 'import * as M from "./model.js";')
  .replace('const { parseClock } = require("./clock.cjs");', 'import { parseClock } from "./clock.js";').replace('module.exports =', 'export');
const notices: Record<string, string> = {
  'const M = require("./model.cjs"),': 'import * as M from "./model.js";',
  'O = require("./organization.cjs"),': 'import { organization as O, codes as K } from "./notice-roster.js";',
  'K = require("./codes.cjs"),': '',
  'Clock = require("./clock.cjs");': 'import * as Clock from "./clock.js";',
  'module.exports = { HEADERS, preview, workbook, archive };': 'export { HEADERS, preview };',
};
const collect: Record<string, string> = {
  'const Excel = require("exceljs");': '',
  'const O = require("./organization.cjs");': 'import { tree as O, phoneKey } from "./notice-roster.js";',
  'const M = require("./model.cjs");': 'import * as M from "./model.js";',
  'const { phoneKey } = require("./person-phone.cjs");': '',
  'const { activityReportName, isExcludedActivityMember } = require("./daily-activity-roster.cjs");': 'import {activityReportName, isExcludedActivityMember} from "./daily-activity-roster.js";',
  'module.exports = {': 'export {',
  'collect, workbook, parseActivityOrder, orderActivityRows,': 'collect, parseActivityOrder, orderActivityRows,',
  'activityHeaders, findingHeaders, updateHeaders, updateIdentity, updateContactIdentity, format,': 'activityHeaders, findingHeaders, updateHeaders,',
};
const hash = ['M.hash([date, session.label, session.start, session.end, session.place]).slice(0, 32)', 'JSON.stringify([date, session.label, session.start, session.end, session.place])'] as const;

export function legacyDaily(): Plugin {
  return {
    name: 'smoa-legacy-daily', enforce: 'pre',
    resolveId(source, importer) {
      if (source.startsWith(PREFIX)) return VIRTUAL + source.slice(PREFIX.length);
      if (importer?.startsWith(VIRTUAL) && source.startsWith('./')) return VIRTUAL + source.slice(2);
      return null;
    },
    load(id) {
      if (!id.startsWith(VIRTUAL)) return null;
      const name = id.slice(VIRTUAL.length), plain = file('frontend/assets/daily/' + name);
      if (existsSync(plain)) return readFileSync(plain, 'utf8');
      const source = file('server/legacy/' + (name === 'daily-area-collect.js' ? 'daily-area-workbook.cjs' : name.replace(/\.js$/, '.cjs')));
      this.addWatchFile(source);
      const line = name === 'activity-notices.js' ? (text: string) => notices[text.trim()] ?? text.replace(...hash) : name === 'daily-area-collect.js' ? (text: string) => collect[text.trim()] ?? text : common;
      return readFileSync(source, 'utf8').split(/\r?\n/).map(line).join('\n');
    },
  };
}
