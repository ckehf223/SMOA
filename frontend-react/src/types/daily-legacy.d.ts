/** legacyDaily 플러그인이 server/legacy 원본에서 만드는 일보 변환 모듈. */
declare module '@daily/daily-area-report.js' {
  export function parse(text: string, year: number, options?: { slashLayouts?: Record<string, string>; preserveGospelStages?: boolean }): { reports: any[]; warnings: string[] };
  export function districtTitle(line: string): string;
}
declare module '@daily/daily-area-collect.js' {
  export function collect(workspace: unknown, parsed: unknown, root: string, order: unknown[], policy: unknown): any;
  export function parseActivityOrder(text: string): any[];
  export const activityHeaders: string[];
}
declare module '@daily/daily-area-slash-layouts.js' {
  export function describeLayouts(layouts: unknown): { stages: string[]; layouts: Record<string, string>; defaults: Record<string, string>; fields: string[] };
  export function parseLayout(text: string): string;
}
declare module '@daily/activity-notices.js' {
  export const HEADERS: string[];
  export function preview(workspace: unknown, text: string, options: { date: string; activityKind: string }): { activityRows: any[]; errors: string[]; warnings: string[] };
}
