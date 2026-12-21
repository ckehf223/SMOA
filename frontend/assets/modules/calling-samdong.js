import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';

export function samdongRequest(programId, row, { useExport, roundCode, stored }) {
  return {
    path: '/api/programs/' + programId + (useExport ? '/export' : '') + '/samdong/' + row.id,
    selection: { rowVersion: row.rowVersion, roundCode, attemptId: stored?.id, attemptVersion: stored?.rowVersion }
  };
}

export function samdongActions(ctx, row, options) {
  const { path, selection } = samdongRequest(ctx.programId, row, options);
  const { details = {}, message } = options;
  const actions = h('div', { class: 'cd-samdong' });
  const button = (text, onclick, primary = false) =>
    h('button', { type: 'button', class: 'btn small' + (primary ? ' primary' : ''), text, onclick });
  const open = button('만픽 양식 보내기', show, true);
  const status = h('div', { role: 'status' });
  const close = () => { clear(status); clear(actions).append(open, status); open.focus(); };
  actions.append(open, status);

  async function show() {
    open.disabled = true;
    status.textContent = '삼동이 그룹 정보를 확인하고 있습니다.';
    try {
      const defaults = await ctx.api.post(path, { ...selection, action: 'defaults' });
      if (!actions.isConnected) return;
      clear(status);
      const district = select([['', '구역 선택'], ...Array.from({ length: 10 }, (_, i) => [String(i + 1), (i + 1)+'구역'])],
        defaults.districtNumber, { required: true });
      const category = select(['노방', '소셜링'], '노방');
      const leader = h('input', { value: defaults.districtLeader, maxlength: 60, placeholder: '삼동이에서 입력 가능' });
      district.addEventListener('change', () => {
        leader.value = district.value === defaults.districtNumber ? defaults.districtLeader : '';
      });
      const day = h('input', { type: 'date', value: details.meetingDate || '', required: true });
      const clock = h('input', { type: 'time', step: 60, value: details.meetingTime || '', required: true });
      const title = h('strong');
      const refresh = () => {
        title.textContent = '만픽. 3-' + (district.value || '?') + ' ' + row.targetName + '(' + (row.introducerName || '') + '//)';
      };
      district.addEventListener('change', refresh);
      refresh();
      const confirm = button('삼동이로 보내기', prepare, true);
      const panel = h('div', { class: 'cd-samdong-panel' },
        h('strong', { text: '삼동이 · 만픽 그룹 만들기' }),
        h('div', { class: 'cd-samdong-pair' }, field('구역', district), field('분류', category)),
        field('구역장', leader), h('div', { class: 'cd-samdong-pair' }, field('만남일자', day), field('만남 시간', clock)),
        title,
        h('small', { text: '만픽 원문은 삼동이 개인 대화에만 보냅니다. 텔레그램에서 시작 → 그룹 만들기를 누르면 제목·사진·체크리스트와 알림이 설정됩니다.' }),
        h('small', { text: '한국 시간 기준입니다. 여기서 수정한 내용은 이번 전송에만 적용됩니다.' }),
        h('div', { class: 'actions' }, confirm, button('취소', close)));
      clear(actions).append(panel, status);
      panel.scrollIntoView({ block: 'nearest' });

      async function prepare() {
        if (panel.inert || ![district, day, clock].every(input => input.reportValidity())) return;
        const meeting = day.value + ' ' + clock.value;
        if (!(Date.parse(day.value + 'T' + clock.value + ':00+09:00') > Date.now())) {
          clear(status).append(notice('warn', '현재 이후의 만남 일시를 입력하세요.'));
          return;
        }
        panel.inert = true;
        status.textContent = '삼동이에게 전달하고 있습니다.';
        try {
          const result = await ctx.api.post(path, { ...selection, action: 'prepare', category: category.value,
            districtNumber: district.value, districtLeader: leader.value.trim(), meeting,
            text: message({ ...details, meetingDate: day.value, meetingTime: clock.value }) });
          if (!actions.isConnected) return;
          if (typeof result.code !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(result.code)) throw Error('삼동이 연결을 다시 시도해 주세요.');
          const link = h('a', { class: 'btn primary small', href: 'https://t.me/samdong_bot?start=mp_' + result.code,
            text: '삼동이 열기', target: '_blank', rel: 'noopener noreferrer' });
          clear(actions).append(h('small', { text: '텔레그램에서 시작을 눌러 주세요. 5분 동안 한 번만 열 수 있는 링크입니다. 다른 사람과 공유하지 마세요.' }),
            h('div', { class: 'actions' }, link, button('다시 준비', close)));
          link.click();
        } catch (error) {
          clear(status).append(notice('error', errorMessage(error)));
          status.scrollIntoView({ block: 'nearest' });
        } finally { panel.inert = false; }
      }
    } catch (error) {
      clear(status).append(notice('error', errorMessage(error)));
    } finally { open.disabled = false; }
  }
  return actions;
}
