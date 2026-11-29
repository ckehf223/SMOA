import { field, h, select } from '../js/ui.js';
import { action, column, dateFields, districtKey, districtSelect, editor, editorActions, input, mountData, saveRow, section } from './business-ui.js';
import { mobileRecordList } from './mobile-record-list.js';

const STATUSES = ['미기록', '적극적 활동자', '전도비 후원자', '소극적 활동자', '비활동자'];
const MODES = [['month', '월별'], ['day', '일자별'], ['range', '기간 조회'], ['all', '전체 기록']];
const number = (value) => value.toLocaleString('ko-KR');
const statusLabel = (data, index) => data.statusLabels?.[index] || STATUSES[index];
const statusOptions = (data) => (data.statusOrder ?? STATUSES.map((_, index) => index))
  .map((index) => [index, statusLabel(data, index)]);
const statusCount = (data, index) => Number(data.countsByStatus?.[index] ?? data.counts[statusLabel(data, index)] ?? 0);

function moveDate(value, fallback, step, month) {
  const anchor = new Date((value || fallback) + (month ? '-01' : '') + 'T00:00:00Z');
  if (!Number.isFinite(anchor.getTime())) return fallback;
  if (month) anchor.setUTCMonth(anchor.getUTCMonth() + step);
  else anchor.setUTCDate(anchor.getUTCDate() + step);
  return anchor.toISOString().slice(0, month ? 7 : 10);
}

function picker(label, name, value, today, month = false) {
  const control = input(name, value, { type: month ? 'month' : 'date' });
  const step = (direction, symbol, description) => h('button', {
    class: 'btn small', type: 'button', text: symbol, 'aria-label': description,
    onclick: () => { control.value = moveDate(control.value, today, direction, month); },
  });
  const reset = action(month ? '이번 달' : '오늘', () => { control.value = today; }, 'small ghost');
  return { control, node: h('div', { class: 'regional-date-picker' },
    field(label, control), step(-1, '‹', month ? '이전 달' : '이전 날'), step(1, '›', month ? '다음 달' : '다음 날'), reset) };
}

function activitySummary(data) {
  const [unrecorded, active, support, passive, inactive] = STATUSES.map((_, index) => statusCount(data, index));
  const working = active + support + passive;
  return [working, inactive, working + inactive, unrecorded];
}

function statusTag(code, name) {
  return h('span', { class: 'regional-status regional-status-' + (code ?? 'unknown') },
    code ? h('span', { 'aria-hidden': 'true', text: code }) : null, name || STATUSES[Number(code) || 0]);
}

function summaryView(ctx, data, values) {
  const month = values.mode === 'month';
  const unit = values.mode === 'all' ? '건' : '명';
  const current = activitySummary(data);
  const labels = values.mode === 'all' ? ['활동 기록', '비활동 기록', '기록 합계'] : ['활동자', '비활동자', '기록 인원', '명부 미기록'];
  const cards = labels.map((label, index) => h('article',
    { class: 'regional-summary-card' }, h('h4', { text: label }),
    h('strong', { text: number(current[index]) }, h('small', { text: unit }))));
  const title = values.mode === 'all' ? '전체 활동 기록 요약' : '활동 상태 요약';
  const scope = data.districts.find((row) => districtKey(row) === districtKey(values));
  const period = month ? values.month || data.today.slice(0, 7)
    : values.mode === 'day' ? values.date || data.today
      : values.mode === 'range' ? values.from + ' — ' + values.to : '';
  const caption = h('p', { class: 'muted', text: [period, scope?.districtName || '전체 구역'].filter(Boolean).join(' · ') });
  if (month) {
    const previousMonth = moveDate(period, period, -1, true);
    const params = new URLSearchParams({ mode: 'month', month: previousMonth });
    if (values.regionCode && values.districtCode) {
      params.set('regionCode', values.regionCode);
      params.set('districtCode', values.districtCode);
    }
    ctx.api.get('/api/programs/regionalActivity/data/list?' + params).then((previous) => {
      if (!caption.isConnected) return;
      caption.textContent += ' · 전월 ' + previousMonth;
      const prior = activitySummary(previous);
      cards.forEach((card, index) => {
        const delta = current[index] - prior[index];
        const className = delta === 0 ? '' : delta > 0 ? ' up' : ' down';
        card.append(h('p', { class: 'regional-comparison' },
          prior[2] ? '전월 ' + number(prior[index]) + '명' : '전월 기록 없음',
          prior[2] && current[2] ? h('span', { class: 'regional-change' + className, text: (delta > 0 ? '+' : '') + number(delta) + '명' }) : null));
      });
    }).catch(() => { if (caption.isConnected) caption.textContent += ' · 전월 조회 불가'; });
  }
  return h('section', { class: 'regional-summary' },
    h('header', { class: 'activity-goal-heading' }, h('h3', { text: title }), caption),
    month || values.mode === 'range' ? h('p', { class: 'muted',
      text: '현재 명부에 있는 구성원마다 기간 중 가장 높은 활동 상태를 한 번 집계합니다.' }) : null,
    data.unknownCount ? h('p', { class: 'muted', text: `분류되지 않은 활동 상태 ${number(data.unknownCount)}${unit}` }) : null,
    h('div', { class: 'regional-summary-grid' }, cards),
    h('div', { class: 'regional-status-totals' }, statusOptions(data).map(([index, label]) =>
      h('span', {}, statusTag(index, label), h('strong', { text: number(statusCount(data, index)) + unit })))));
}

export async function mount(ctx) {
  if (!document.getElementById('activity-goals-style')) document.head.append(h('link',
    { id: 'activity-goals-style', rel: 'stylesheet', href: '/assets/css/activity-goals.css' }));
  ctx.container.classList.add('activity-goal-view', 'regional-activity-view');
  const endpoint = '/api/programs/regionalActivity/data/items';
  return mountData(ctx, {
    defaults: { mode: 'month' },
    xlsx: 'regional-activity.xlsx',
    fields(data, values) {
      const mode = input('mode', values.mode, { type: 'hidden' });
      const date = picker('조회일', 'date', values.date || data.today, data.today);
      const todayMonth = data.today.slice(0, 7);
      const month = picker('조회월', 'month', values.month || todayMonth, todayMonth, true);
      const range = dateFields({ from: values.from || todayMonth + '-01', to: values.to || data.today });
      const buttons = MODES.map(([key, label]) => h('button', { class: 'btn small', type: 'button', text: label,
        onclick: () => { mode.value = key; update(); },
      }));
      const update = () => {
        buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(MODES[index][0] === mode.value)));
        date.node.hidden = date.control.disabled = mode.value !== 'day';
        month.node.hidden = month.control.disabled = mode.value !== 'month';
        for (const label of range) {
          label.hidden = mode.value !== 'range';
          label.lastChild.disabled = label.hidden;
          label.lastChild.required = !label.hidden;
        }
      };
      update();
      return [h('div', { class: 'regional-mode-row', role: 'group', 'aria-label': '조회 기준' }, mode, ...buttons),
        date.node, month.node, ...range,
        field('구역', districtSelect(data.districts, 'scope', districtKey(values))),
        field('활동 상태', select([['', '전체 상태'], ...statusOptions(data)], values.status, { name: 'status' }))];
    },
    render(data, values, context, refresh) {
      const canWrite = context.permissions?.write;
      const dailyView = values.mode === 'day' || values.mode === 'all';
      const writableMembers = data.members.filter((member) => member.regionCode && member.districtCode);
      const open = (row = {}) => {
        const status = field('활동 상태', select([['', '상태 선택'], ...statusOptions(data).filter(([index]) => index > 0)],
          row.status || '', { name: 'status', required: true }));
        if (row.id) {
          editor(context, '활동 상태 편집', [
            h('p', { class: 'muted', text: [row.memberName, row.districtName, row.date || row.month].filter(Boolean).join(' · ') }),
            status,
          ], (body) => saveRow(context, endpoint, row, { status: Number(body.status) }), refresh);
          return;
        }
        const date = field('활동일', input('date', values.mode === 'day' && values.date ? values.date : data.today, { type: 'date', required: true }));
        editor(context, '활동일 기록', [date,
          field('구성원', select([['', '구성원 선택'], ...writableMembers.map((member) => [member.id,
            [member.name, member.regionName, member.districtName, member.classLabel].filter(Boolean).join(' / ')])], row.memberId,
          { name: 'memberId', required: true })),
          status,
        ], (body) => saveRow(context, endpoint, row, { ...body, status: Number(body.status) }), refresh);
      };
      const records = section((values.mode === 'range' ? '구성원별 기간 활동기록' : '구성원별 활동기록') + ' (' + number(data.items.length)
        + (values.mode === 'all' ? '건)' : '명)'), [
          column('memberName', '구성원', (row) => h('div', { class: 'activity-member' },
            h('strong', { text: row.memberName || '명부 미연결' }), row.className ? h('small', { class: 'muted', text: row.className }) : null)),
          column('regionName', '지역'), column('districtName', '구역'), column('month', '활동월'),
          column('date', dailyView ? '기록일' : '기준 기록일', (row) => row.date || '—'),
          column('statusName', '활동 상태', (row) => statusTag(row.status, row.statusName)),
          ...(canWrite && dailyView ? [column('actions', '관리', (row) => row.editable ? row.id
            ? editorActions(context, endpoint, row, open, refresh)
            : action('등록', () => open(row)) : null)] : []),
        ], data.items, '조회 조건에 맞는 활동기록이 없습니다.');
      mobileRecordList(records.querySelector('.table-wrap'), 0);
      return [
        summaryView(context, data, values),
        canWrite && writableMembers.length ? h('div', { class: 'activity-goal-toolbar actions' },
          action('활동일 기록', () => open(), 'primary')) : null,
        records,
      ];
    },
  });
}
