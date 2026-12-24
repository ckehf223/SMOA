import { errorMessage, h, notice } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { qualificationAdviceBadge, qualificationBadge, qualificationButton, qualificationCheckBadge } from './qualification-badge.js';

export function dailyQualificationButton(ctx, target, decision, url) {
  const button = qualificationButton(decision, {
    'aria-haspopup': 'dialog', title: '합자 판별 근거 보기',
    onclick: () => openOpinion(ctx, target.name, url, button)
  });
  button.setAttribute('aria-label', target.name + ' ' + button.getAttribute('aria-label') + ' 근거 보기');
  return button;
}

function opinionContent(name, data) {
  const checks = data.checks || [];
  const byCode = code => checks.find(row => row.code === code);
  const age = byCode('AGE');
  const travel = byCode('TRAVEL') || byCode('TRAVEL_SOURCE');
  const field = byCode('FIELD');
  const issue = byCode('DISABLED') || byCode('CONFIG');
  const summary = h('section', { class: 'daily-opinion-summary' },
    h('div', { class: 'daily-opinion-line' }, h('strong', { text: name }),
      data.finalDecision ? h('span', { class: 'muted', text: '관리자 최종 판정' }) : null,
      qualificationBadge(data.decision)),
    data.referenceDate ? h('p', { class: 'muted', text: '신청일 ' + data.referenceDate + ' 기준' }) : null);
  if (data.finalDecision && data.automaticDecision && data.finalDecision !== data.automaticDecision) {
    summary.append(h('div', { class: 'daily-opinion-line muted' },
      h('span', { text: '자동 판별' }), qualificationBadge(data.automaticDecision)),
      h('p', { class: 'muted', text: '아래 항목은 자동 판별 당시의 근거입니다.' }));
  }
  if (issue || (!age && !travel && !field)) {
    return [summary, notice('info', issue?.detail || '저장된 항목별 판별 근거가 없습니다.')];
  }

  function section(title, check, badge, details, note) {
    return h('section', { class: 'daily-opinion-check' },
      h('div', { class: 'daily-opinion-line' }, h('h4', { text: title }), check ? badge(check.verdict) : null),
      details.length ? details.map(text => h('p', { text })) : h('p', { class: 'muted', text: '저장된 근거가 없습니다.' }),
      note ? h('p', { class: 'muted', text: note }) : null);
  }
  const ageDetails = [age?.detail].filter(Boolean);
  if (data.koreanAge != null && !age?.detail?.includes(data.koreanAge + '세')) {
    ageDetails.unshift('신청일 기준 한국나이 ' + data.koreanAge + '세');
  }
  const travelDetails = [...new Set([byCode('TRAVEL')?.detail, byCode('TRAVEL_SOURCE')?.detail].filter(Boolean))];
  return [summary,
    section('나이', age, qualificationCheckBadge, ageDetails),
    section('거주지', travel, qualificationCheckBadge, travelDetails),
    section('학과·직종 참고 의견', field, qualificationAdviceBadge, [field?.detail].filter(Boolean),
      '시간 확보 가능성에 대한 참고 의견으로, 합자 판정에는 반영되지 않습니다.')];
}

function openOpinion(ctx, name, url, trigger) {
  const controller = new AbortController();
  const content = h('div', { class: 'daily-opinion-content', 'aria-live': 'polite' });
  const dialog = h('dialog', {
    class: 'daily-opinion-dialog', 'aria-label': name + ' 합자 판별 근거',
    onclose: () => {
      controller.abort();
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    }
  }, h('header', {}, h('h3', { text: '합자 판별 근거' }),
    h('button', { type: 'button', class: 'btn ghost', 'aria-label': '닫기', autofocus: true,
      onclick: () => dialog.close() }, icon('close'))), content);

  async function load() {
    content.replaceChildren(h('p', { class: 'muted', role: 'status', text: '판별 근거를 불러오고 있습니다.' }));
    try {
      const data = await ctx.api.get(url, { signal: controller.signal });
      if (dialog.open && dialog.isConnected) content.replaceChildren(...opinionContent(name, data));
    } catch (error) {
      if (!dialog.open || !dialog.isConnected) return;
      content.replaceChildren(notice('error', errorMessage(error)));
      if (!error.status || error.status >= 500) {
        content.append(h('button', { class: 'btn', type: 'button', text: '다시 시도', onclick: load }));
      }
    }
  }
  ctx.container.append(dialog);
  dialog.showModal();
  void load();
}
