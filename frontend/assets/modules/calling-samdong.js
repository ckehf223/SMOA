import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';

import { openSamdongAccount, samdongStatus } from '../js/samdong-account.js';

export function samdongRequest(programId, row, { useExport, roundCode, stored }) {
  return {
    path: '/api/programs/' + programId + (useExport ? '/export' : '') + '/samdong/' + row.id,
    selection: { rowVersion: row.rowVersion, roundCode, attemptId: stored?.id, attemptVersion: stored?.rowVersion }
  };
}

export function samdongActions(ctx, row, options) {
  const { path, selection } = samdongRequest(ctx.programId, row, options);
  const { details = {}, message, preview, caller } = options;
  const actions = h('div', { class: 'cd-samdong' });
  const button = (text, onclick, primary = false) =>
    h('button', { type: 'button', class: 'btn small' + (primary ? ' primary' : ''), text, onclick });
  const open = button('만픽 양식 보내기', show, true);
  const status = h('div', { role: 'status' });
  const close = () => { preview(message(details, row.introducerName)); clear(status); clear(actions).append(open, status); open.focus(); };
  actions.append(open, status);

  async function show() {
    open.disabled = true;
    status.textContent = '삼동이 그룹 정보를 확인하고 있습니다.';
    try {
      const [defaults, connection] = await Promise.all([
        ctx.api.post(path, { ...selection, action: 'defaults' }), samdongStatus(ctx.api)
      ]);
      if (!actions.isConnected) return;
      clear(status);
      const district = select([['', '구역 선택'], ...Array.from({ length: 10 }, (_, i) => [String(i + 1), (i + 1)+'구역'])],
        defaults.districtNumber, { required: true });
      const category = select(['노방', '소셜링'], '노방');
      const introducer = h('input', { value: row.introducerName || '', maxlength: 60, required: true,
        placeholder: '찾기한 인도자', autocomplete: 'off' });
      const assigned = h('input', { value: caller || '', readonly: true, placeholder: '배분 정보 없음' });
      const leader = h('input', { value: defaults.districtLeader, maxlength: 60, placeholder: '삼동이에서 입력 가능' });
      district.addEventListener('change', () => {
        leader.value = district.value === defaults.districtNumber ? defaults.districtLeader : '';
      });
      const day = h('input', { type: 'date', value: details.meetingDate || '', required: true });
      const clock = h('input', { type: 'time', step: 60, value: details.meetingTime || '', required: true });
      const title = h('strong');
      const body = () => message({ ...details, meetingDate: day.value, meetingTime: clock.value }, introducer.value.trim());
      const refresh = () => {
        introducer.setCustomValidity(!introducer.value.trim() || introducer.value.includes('|') ? '찾기를 한 인도자 이름을 입력해 주세요.' : '');
        preview(body());
        title.textContent = '만픽. 3-' + (district.value || '?') + ' ' + row.targetName + '(' + (introducer.value.trim() || '?') + '//)';
      };
      for (const input of [introducer, day, clock]) {
        input.addEventListener('input', refresh);
        input.addEventListener('change', refresh);
      }
      district.addEventListener('change', refresh);
      refresh();
      let version, requestId;
      const confirm = button('삼동이로 보내기', prepare, true);
      const linked = h('div', { class: 'actions' });
      function updateAccount(state) {
        version = state.linked ? state.version : null;
        requestId = crypto.randomUUID();
        confirm.disabled = !version;
        clear(linked).append(h('small', { text: version ? '내 텔레그램 ID ' + state.telegramId : '처음 한 번만 내 텔레그램을 연결하세요.' }),
          button(version ? '연동 관리' : '내 텔레그램 연동', () => openSamdongAccount(ctx.api, updateAccount)));
        clear(status);
      }
      updateAccount(connection);
      const panel = h('div', { class: 'cd-samdong-panel' },
        h('strong', { text: '삼동이 · 만픽 그룹 만들기' }), linked,
        h('div', { class: 'cd-samdong-pair' }, field('구역', district), field('분류', category)),
        h('div', { class: 'cd-samdong-pair' }, field('인도자', introducer), field('콜링자', assigned)),
        field('구역장', leader), h('div', { class: 'cd-samdong-pair cd-samdong-schedule' }, field('만남일자', day), field('만남 시간', clock)),
        title,
        h('small', { text: '삼동이에만 보냅니다. 텔레그램에서 그룹 생성을 확인하면 제목과 사진 적용 후 만픽 원문과 체크리스트가 그룹에 차례로 게시됩니다.' }),
        h('small', { text: '콜링자는 해당 차수의 배분 기준입니다. 인도자와 만남 일시(한국 시간)는 원본 기록을 바꾸지 않고 이번 양식에만 반영합니다.' }),
        h('div', { class: 'actions' }, confirm, button('취소', close)));
      clear(actions).append(panel, status);
      panel.scrollIntoView({ block: 'nearest' });

      async function prepare() {
        if (!version || panel.inert || ![district, introducer, day, clock].every(input => input.reportValidity())) return;
        const meeting = day.value + ' ' + clock.value;
        if (!(Date.parse(day.value + 'T' + clock.value + ':00+09:00') > Date.now())) {
          clear(status).append(notice('warn', '현재 이후의 만남 일시를 입력하세요.'));
          return;
        }
        panel.inert = true;
        status.textContent = '삼동이에게 전달하고 있습니다.';
        try {
          const result = await ctx.api.post(path, { ...selection, action: 'prepare', version, requestId, category: category.value,
            districtNumber: district.value, introducerName: introducer.value.trim(), districtLeader: leader.value.trim(), meeting,
            text: body() });
          if (!actions.isConnected) return;
          if (!result.delivered) throw Error('전송 상태를 확인해 주세요.');
          const link = h('a', { class: 'btn primary small', href: 'https://t.me/samdong_bot',
            text: '삼동이 열기', target: '_blank', rel: 'noopener noreferrer' });
          clear(actions).append(notice('success', '삼동이에 보냈습니다. 개인 대화에서 그룹 만들기를 진행해 주세요.'),
            h('div', { class: 'actions' }, link, button('다시 준비', close)));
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
