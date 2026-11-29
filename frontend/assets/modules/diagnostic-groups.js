import { h } from '../js/ui.js';
import { reportGrid } from './report-view.js';

const roles = ['전일자', '반일자', '직장인', '기타', '미입력'];
const formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const number = n => Number.isFinite(n) ? formatter.format(n) : '—';
const percent = n => Number.isFinite(n) ? number(100 * n) + '%' : '—';
const fraction = (a, b) => b ? a / b : null;
const panel = (title, hint, ...body) => h('section', { class: 'panel' }, h('h3', { text: title }),
  hint ? h('p', { class: 'muted', text: hint }) : null, body);
const col = (key, label) => ({ key, label });

export function staffingView(data) {
  const rows = data.classes;
  const base = col('label', '반');
  const breakdown = (key, total) => roles.map(label => ({ label, render: row => {
    const n = row[key][label] || 0;
    return total ? number(n) + '명 · ' + percent(fraction(n, row[total])) : number(n);
  } }));
  return h('div', { class: 'detail-view-stack' },
    panel('반별 명부 구성', '현재 명부에 있는 인원을 반과 직업구분별로 집계합니다.',
      reportGrid('반별 명부 구성', [base, col('roster', '명부 인원'), ...breakdown('roles', 'roster')], rows)),
    panel('실제 노방 참여', '활동 당시 반과 현재 반이 일치하는 활동자는 기간에 한 번 셉니다.',
      reportGrid('반별 노방 참여', [base, col('participants', '참여자'), ...breakdown('participantRoles'),
        { label: '순인시간', render: r => number(r.minutes / 60) }, col('matched', '연결 찾기'),
        { label: '건/인시간', render: r => number(fraction(r.matched * 60, r.minutes)) }], rows)),
    panel('반별 찾기와 7일 내 만픽', '', reportGrid('반별 찾기와 도달', [base, col('findings', '찾B'), col('completed', '관찰 완료'),
      col('reached', '7일 내 만픽'), col('observing', '관찰 중'), { label: '도달률', render: r => percent(fraction(r.reached, r.completed)) }], rows)),
    panel('명부 구성과 실적의 관계', '구역·반별 직업 인원과 기간 중 찾B 인원의 스피어만 순위상관입니다.',
      h('div', { class: 'diagnostic-comparison-cards' }, data.associations.map(a => h('article', {},
        h('h4', { text: a.role + ' 수와 고유 찾B 인원' }), h('strong', { text: number(a.rho) }),
        h('p', { text: a.districts + '개 구역 · ' + a.samples + '개 구역·반' }),
        a.reason ? h('small', { text: a.reason }) : null)))));
}

export function demographicsView(data) {
  return panel('대상자 구성', '선택 기간에 찾은 고유 대상자 ' + number(data.total) + '명 기준 · 미입력도 구성비에 포함합니다.',
    h('div', { class: 'diagnostic-populations' }, [['나이', data.age], ['성별', data.gender], ['거주 권역', data.residence]].map(([label, dist]) =>
      h('section', {}, h('h4', { text: label }), h('small', { text: '입력 ' + dist.recorded + '명 · 미입력 ' + dist.missing + '명 · 확인 필요 ' + dist.uncertain + '명' }),
        dist.rows.length ? h('ul', {}, dist.rows.map(b => h('li', {}, h('span', { text: b.label }),
          h('strong', { text: number(b.count) + '명 · ' + percent(b.share) }),
          h('progress', { max: 1, value: b.share, 'aria-label': label + ' ' + b.label + ' 구성비' })))) : h('p', { text: '기간 내 찾기 기록이 없습니다.' })))));
}

export function periodReview(periods) {
  if (periods.length !== 3) return null;
  const measures = [
    { label: '노방 인시간당 찾기', threshold: 3, value: p => p.linked.perHour,
      base: p => p.linked.sessions, sample: p => p.linked.matched + '건 / ' + number(p.linked.minutes / 60) + '인시간',
      quality: p => p.linked.unmatched || Object.entries(p.linkageQuality).some(([k, n]) => k !== 'missingPlace' && k !== 'missingTime' && n),
      display: n => number(n), unit: '건/인시간' },
    ...periods[0].cohorts.map((c, i) => ({ label: c.label + ' · ' + c.days + '일', threshold: 10,
      value: p => p.cohorts[i].rate, base: p => p.cohorts[i].completed, sample: p => p.cohorts[i].reached + '명 / 관찰 완료 ' + p.cohorts[i].completed + '명',
      pending: p => p.cohorts[i].observing, display: percent, unit: '' })),
  ];
  return panel('이번 기간의 변화', '', h('div', { class: 'diagnostic-comparison-cards' }, measures.map(m => {
    const [current, prior, earlier] = periods.map(m.value);
    const delta = current == null || prior == null ? null : current - prior;
    const incomplete = periods.some(p => m.base(p) < m.threshold || m.value(p) == null || m.pending?.(p) || m.quality?.(p));
    let status = '추가 관찰';
    if (periods.slice(0, 2).some(p => m.quality?.(p))) status = '자료 보완';
    else if (!incomplete) {
      if (current > prior && prior > earlier) status = '유지 후보';
      if (current < prior && prior < earlier) status = '점검 후보';
      if (current === prior) status = '같은 값';
    }
    const diff = delta == null ? '—' : (delta > 0 ? '+' : '') + number(m.unit ? delta : delta * 100) + (m.unit || '%p');
    return h('article', { class: 'diagnostic-review-card' },
      h('header', {}, h('h4', { text: m.label }), h('span', { class: 'diagnostic-review-status', text: status })),
      h('strong', { text: m.display(current) + (current == null ? '' : m.unit) }),
      h('p', { text: m.sample(periods[0]) }), h('dl', {},
        h('div', {}, h('dt', { text: '직전 기간' }), h('dd', { text: m.display(prior) + (prior == null ? '' : m.unit) })),
        h('div', {}, h('dt', { text: '증감' }), h('dd', { text: diff }))),
      incomplete ? h('small', { text: m.unit ? '기간별 3회차와 활동 연결 기록을 확인하세요.' : '기간별 관찰 완료 10명과 관찰 중 인원을 확인하세요.' }) : null);
  })));
}
