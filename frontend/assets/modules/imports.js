import { clear, errorMessage, h, notice } from '../js/ui.js';
import { mountDailyWorkbooks } from './daily-workbooks.js';
import { icon } from '../js/icons.js';
import { useReportLayout } from './report-view.js';
import { programLinkAttrs } from '../js/app-route.js';

export async function mount(ctx) {
  if (ctx.programId === 'reports') return templates(ctx);
  return mountDailyWorkbooks(ctx);
}

async function templates(ctx) {
  useReportLayout(ctx.container);
  const entries = await ctx.api.get('/api/programs/reports/templates');
  const status = h('div', { role: 'status' });
  const download = ({ id, name }) => h('button', { type: 'button', class: 'btn',
      onclick: async () => {
        try {
          await ctx.api.download(`/api/programs/reports/export/${id}.xlsx`, `${name}.xlsx`);
        } catch (error) {
          clear(status).append(notice('error', errorMessage(error)));
        }
      },
    }, icon('download'), name);
  const panels = [
    ['활동·찾기 일보 변환', '구역 일보를 붙여넣고 활동자와 찾기·업데이트 내역을 확인합니다.',
      entries.filter(item => item.id === 'daily-input')],
    ['데이터별 개별 엑셀 입력', '대상자와 활동 기록을 입력할 양식을 선택하세요.',
      entries.filter(item => item.id !== 'daily-input')],
  ];
  const dailyAccess = ctx.me?.permissions?.daily;
  const dailyLink = dailyAccess?.read && dailyAccess.access && ctx.me?.menus?.some(menu => menu.programId === 'daily')
    ? h('a', { class: 'btn primary', ...programLinkAttrs('daily'), text: '일보 변환 열기' }) : null;
  ctx.container.append(h('div', { class: 'report-template-panels' }, panels.map(([title, hint, items], index) =>
    h('section', { class: 'panel' }, h('h3', { text: title }), h('p', { class: 'muted', text: hint }),
      h('div', { class: 'actions' }, index === 0 ? dailyLink : null,
        items.map(entry => ctx.permissions.export ? download(entry) : h('span', { text: entry.name })))))),
    status);
}
