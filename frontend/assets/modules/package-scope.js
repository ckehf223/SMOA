import { h } from '../js/ui.js';

const districtKey = d => JSON.stringify([d.regionCode, d.districtCode]);

export function classDistrictChoices(reference) {
  const regions = new Map(reference.regions.filter(r => r.active).map(r => [r.regionCode, r]));
  const active = new Map(reference.districts.filter(d => d.active && regions.has(d.regionCode))
    .map(d => [districtKey(d), d]));
  const seen = new Set();
  return (reference.classGroups || []).flatMap(group => {
    const key = JSON.stringify([group.regionCode, group.classCode]);
    if (!regions.has(group.regionCode) || !group.classCode || seen.has(key)) return [];
    seen.add(key);
    const keys = new Set(group.districts.filter(d => d.regionCode === group.regionCode).map(districtKey));
    const districts = [...active].filter(([key]) => keys.has(key)).map(([, district]) => district);
    return districts.length ? [{ ...group, regionName: regions.get(group.regionCode).name, districts }] : [];
  });
}

export function scopePicker(reference, scope) {
  const all = h('input', { type: 'radio', name: 'package-scope', checked: scope?.type === 'ALL' });
  const org = h('input', { type: 'radio', name: 'package-scope', checked: scope?.type !== 'ALL' });
  const existing = new Map((scope?.districts ?? []).map(d => [districtKey(d), d]));
  const regions = new Map(reference.regions.map(r => [r.regionCode, r]));
  const districtGroups = new Map();
  const inputs = [];
  const classInputs = [];
  const summary = h('p', { class: 'package-scope-summary', role: 'status' });

  function addDistrict(district, active, missing = false) {
    const key = districtKey(district);
    const input = h('input', { type: 'checkbox', checked: existing.has(key),
      'aria-label': `${regions.get(district.regionCode)?.name ?? district.regionCode} ${district.name ?? district.districtCode}` });
    input.addEventListener('change', () => {
      if (!active) input.disabled = true;
      update();
    });
    const entry = { input, district, active };
    inputs.push(entry);
    if (!districtGroups.has(district.regionCode)) districtGroups.set(district.regionCode, []);
    districtGroups.get(district.regionCode).push(h('label', { class: 'package-district-choice' }, input,
      h('span', { text: (district.name ?? district.districtCode) + (missing ? ' (등록되지 않음)' : active ? '' : ' (비활성)') })));
    existing.delete(key);
  }
  for (const district of reference.districts) {
    const active = Boolean(district.active && regions.get(district.regionCode)?.active);
    if (active || existing.has(districtKey(district))) addDistrict(district, active);
  }
  for (const district of [...existing.values()]) addDistrict(district, false, true);

  const activeInputs = new Map(inputs.filter(e => e.active).map(e => [districtKey(e.district), e]));
  const classesByRegion = new Map();
  for (const group of classDistrictChoices(reference)) {
    const members = group.districts.map(d => activeInputs.get(districtKey(d))).filter(Boolean);
    if (!members.length) continue;
    const input = h('input', { type: 'checkbox',
      'aria-label': `${group.regionName} ${group.name} 소속 구역 선택` });
    input.addEventListener('change', () => {
      members.forEach(entry => { entry.input.checked = input.checked; });
      update();
    });
    classInputs.push({ input, members });
    if (!classesByRegion.has(group.regionCode)) classesByRegion.set(group.regionCode, []);
    classesByRegion.get(group.regionCode).push(h('label', { class: 'package-class-choice' }, input,
      h('span', {}, h('strong', { text: group.name }),
        h('small', { text: group.districts.map(d => d.name).join(' · ') }))));
  }

  function setAll(checked) {
    for (const entry of inputs) {
      entry.input.checked = checked && entry.active;
      if (!entry.active) entry.input.disabled = true;
    }
    update();
  }
  const classes = h('section', { class: 'package-class-presets' }, h('h4', { text: '반으로 구역 선택' }),
    classesByRegion.size ? [...classesByRegion].map(([code, labels]) =>
      h('fieldset', { class: 'package-district-region' }, h('legend', { text: regions.get(code)?.name ?? code }),
        h('div', { class: 'package-class-choices' }, labels))) :
      h('p', { class: 'muted package-hint', text: '현재 명부에 반·구역 연결이 없습니다. 아래에서 구역을 여러 개 선택할 수 있습니다.' }));
  const districts = h('div', { class: 'package-districts' },
    h('p', { class: 'muted package-hint', text: '반을 선택하면 현재 명부의 소속 구역들이 함께 선택됩니다. 저장한 구역 목록을 기준으로 각 구역의 전체 자료에 권한이 적용됩니다.' }),
    classes,
    h('div', { class: 'package-section-header' }, h('h4', { text: '구역 직접 선택 (복수 선택)' }),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', text: '활성 구역 모두 선택', onclick: () => setAll(true) }),
        h('button', { type: 'button', class: 'btn small', text: '모두 해제', onclick: () => setAll(false) }))),
    [...districtGroups].map(([code, labels]) => h('fieldset', { class: 'package-district-region' },
      h('legend', { text: regions.get(code)?.name ?? code }), h('div', { class: 'package-district-choices' }, labels))),
    summary);

  function update() {
    districts.hidden = all.checked;
    for (const { input, members } of classInputs) {
      const checked = members.filter(e => e.input.checked).length;
      input.checked = checked === members.length;
      input.indeterminate = checked > 0 && checked < members.length;
    }
    const selected = inputs.filter(e => e.input.checked);
    summary.textContent = selected.length
      ? `선택한 구역 ${selected.length}개 · ` + selected.map(e =>
        `${regions.get(e.district.regionCode)?.name ?? e.district.regionCode} / ${e.district.name ?? e.district.districtCode}`).join(', ')
      : '선택한 구역 0개 · 데이터에 접근할 수 없습니다.';
  }
  all.addEventListener('change', update);
  org.addEventListener('change', update);
  update();
  const node = h('fieldset', { class: 'package-editor-section package-scope' },
    h('legend', { text: '데이터 범위' }),
    h('div', { class: 'check-list' }, h('label', {}, all, ' 전체'), h('label', {}, org, ' 반·구역 지정 (복수 선택)')),
    districts);
  return { node, value: () => ({ type: all.checked ? 'ALL' : 'ORG',
    districts: all.checked ? [] : inputs.filter(e => e.input.checked)
      .map(({ district: { regionCode, districtCode } }) => ({ regionCode, districtCode })) }) };
}
