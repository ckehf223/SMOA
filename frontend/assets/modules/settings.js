import { mountQualificationSettings } from './qualification-settings.js';
import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { programLinkAttrs } from '../js/app-route.js';
import { preserveScrollPosition, preserveScrollDuring } from '../js/scroll-position.js';

const WEEK_START_SETTINGS = '/api/programs/settings/data/week-start';
const WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

export async function mount(ctx) {
  const panel = h('section', { class: 'panel settings-panel' });
  const preferences = h('div', { class: 'top-status', 'data-display-controls': 'settings-display' });
  const display = h('section', { class: 'panel settings-display' },
    h('h3', {}, icon('settings'), '내 화면 설정'), preferences);
  clear(ctx.container).append(display, panel);
  document.dispatchEvent(new Event('smoa:display-controls-ready'));
  const menu = ctx.me?.menus?.find((item) => item.programId === 'programs');
  if (menu) ctx.container.append(h('a', { ...programLinkAttrs('programs'), class: 'btn settings-menu' }, icon('flow'), menu.name));
  panel.append(notice('info', '주 시작 요일을 조회하는 중입니다.'));

  function render(settings) {
    const canWrite = settings.writable && ctx.permissions?.write;
    const weekdays = select(WEEKDAYS.map((label, value) => [value, label]), settings.weekStart,
      { name: 'weekStart', disabled: !canWrite });
    const save = h('button', { type: 'submit', class: 'btn primary', text: '설정 저장' });
    save.prepend(icon('check'));
    const status = h('div', { role: 'status' });
    const form = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      if (!canWrite || save.disabled) return;
      save.disabled = true;
      weekdays.disabled = true;
      clear(status);
      try {
        const updated = await ctx.api.put(WEEK_START_SETTINGS, { weekStart: Number(weekdays.value), revision: settings.revision });
        preserveScrollDuring(ctx.container, () => render(updated));
        ctx.toast('주 시작 요일을 저장했습니다.', 'ok');
      } catch (error) {
        status.append(notice('error', errorMessage(error)));
        save.disabled = false;
        weekdays.disabled = false;
        if (error.status === 409) {
          status.append(h('button', { type: 'button', class: 'btn', text: '다시 조회', onclick: load }));
        }
      }
    } },
    field('주 시작 요일', weekdays, '대시보드와 콜링의 주별 조회에 적용합니다.'),
    canWrite ? h('div', { class: 'actions' }, save) : null, status);
    clear(panel).append(h('h3', { text: '기간 집계 설정' }), form);
  }

  function load() {
    return preserveScrollPosition(ctx.container, loadData);
  }

  async function loadData() {
    try {
      render(await ctx.api.get(WEEK_START_SETTINGS));
    } catch (error) {
      clear(panel).append(notice('error', errorMessage(error)));
    }
  }

  await load();
  await mountQualificationSettings(ctx, ctx.container);
}
