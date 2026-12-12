import { icon } from '../js/icons.js';
import { clear, errorMessage, field, h, select } from '../js/ui.js';
import { editor, input } from './business-ui.js';

export const milestones = [
  ['manpikDate', '만픽일'], ['findADate', '찾A일'], ['habBDate', '합B일'], ['habADate', '합A(육따)일'],
  ['youngTtaDate', '영따일'], ['bokshinDate', '복신일'], ['cardReceivedDate', '신카접수일'], ['centerRegisteredDate', '센터등록일'],
];

/** Shared fields for target registration and application resubmission. */
export function targetInformationFields(person,options,{maskedPhone=false}={}) {
  const text=(key,label,attrs={})=>field(label,input(key,person[key]??'',attrs));
  const choice=(key,label,rows,fallback=[])=>{
    const choices=(rows?.length?rows:fallback).map(row=>[String(row.code??row.id),row.name]);
    const value=person[key]||'';if(value&&!choices.some(([code])=>code===value))choices.push([value,value]);
    return field(label,select([['','미입력'],...choices],value,{name:key}));
  };
  return [
    text('foundTime','시간',{type:'time'}),choice('type1','분류1',options.type1),
    choice('type2','분류2',options.type2,['노방','소셜링','온라인','세미나','기타'].map(name=>({code:name,name}))),
    text('place','찾기 장소',{maxlength:80}),text('tool','사용 도구',{maxlength:100}),
    text('name','대상자명 *',{required:true,maxlength:100}),
    maskedPhone?field('연락처 뒤 4자리',h('input',{value:person.phoneLast4||'',readOnly:true,'aria-label':'연락처 뒤 4자리'})):
      text('phone','휴대폰 번호',{type:'tel',autocomplete:'off',maxlength:30}),
    choice('gender','성별',options.genders,['남','여','기타'].map(name=>({code:name,name}))),
    text('age','나이',{maxlength:50}),text('residence','거주지',{maxlength:120}),
  ];
}

function memberPicker(ctx, members, person, required) {
  const initial = String(person.employeeId || '');
  const selected = input('employeeId', initial, { type: 'hidden' });
  const caption = h('span');
  const button = h('button', { class: 'btn target-editor-member-button', type: 'button', 'aria-haspopup': 'dialog', onclick: open },
    caption, icon('search'));
  let choices = [];

  function choose(id) {
    selected.value = id;
    caption.textContent = choices.find(row => row.id === id)?.name || '미입력';
    button.setAttribute('aria-label', '인도자 선택 · ' + caption.textContent);
  }

  function setMembers(rows, value = '') {
    choices = rows.map(row => ({ ...row, id: String(row.id ?? row.code) }));
    if (value && !choices.some(row => row.id === value)) {
      choices.unshift({ id: value, name: person.employeeName || value, className: person.className });
    }
    choose(value);
  }

  function open() {
    const search = h('input', { type: 'search', 'aria-label': '인도자 검색', placeholder: '이름 또는 반을 입력하세요', autocomplete: 'off' });
    const results = h('div', { class: 'target-editor-member-results' });
    const options = required || initial ? choices : [{ id: '', name: '미입력' }, ...choices];
    const dialog = h('dialog', {
      class: 'panel target-editor-member-dialog', 'aria-labelledby': 'target-editor-member-title',
      onclose: () => { dialog.remove(); if (button.isConnected) button.focus({ preventScroll: true }); },
    }, h('header', { class: 'business-editor-head' },
      h('h3', { id: 'target-editor-member-title', text: '인도자 선택' }),
      h('button', { class: 'btn business-editor-close', type: 'button', 'aria-label': '닫기', onclick: () => dialog.close() }, icon('close'))),
    search, results);

    function render() {
      const query = search.value.trim().toLocaleLowerCase('ko-KR');
      const found = options.filter(row => [row.name, row.className].filter(Boolean).join(' ').toLocaleLowerCase('ko-KR').includes(query));
      clear(results).append(...(found.length ? found.map(row => h('button', {
        class: 'btn target-editor-member-choice', type: 'button', 'aria-pressed': String(row.id === selected.value),
        onclick: () => { choose(row.id); dialog.close(); },
      }, h('strong', { text: row.name }), row.className && h('small', { class: 'muted', text: row.className })))
        : [h('p', { class: 'muted', role: 'status', text: '선택할 인도자가 없습니다.' })]));
    }

    search.addEventListener('input', render);
    render();
    ctx.container.append(dialog);
    dialog.showModal();
    search.focus();
  }

  setMembers(members, initial);
  const element = h('div', { class: 'field', role: 'group', 'aria-label': '인도자' },
    h('span', { class: 'field-label', text: required ? '인도자 *' : '인도자' }), button, selected);
  return { element, selected, button, setMembers };
}

/** Both entry points save the same person and use the permissions of the open program. */
export async function openTargetEditor(ctx, initial, id, refresh) {
  const daily = ctx.programId === 'dailyEvangelism';
  const requestId = daily && !id ? crypto.randomUUID() : null;
  const visibleMilestones = daily ? milestones.slice(0, -2) : milestones;
  const api = '/api/programs/' + encodeURIComponent(ctx.programId) + '/target-editor';
  const date = initial.date || new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  const scope = { date, regionCode: initial.regionCode || '', districtCode: initial.districtCode || '' };
  try {
    const getOptions = () => ctx.api.get(api + '/options?' + new URLSearchParams(scope));
    let options = await getOptions();
    if (!scope.districtCode && options.districts.length) {
      scope.regionCode = options.districts[0].regionCode;
      scope.districtCode = options.districts[0].districtCode;
      options = await getOptions();
    }
    if (!scope.districtCode) throw new Error('대상자를 등록할 구역이 없습니다.');
    const path = api + '/items' + (id ? '/' + encodeURIComponent(id) : '');
    const person = id ? await ctx.api.get(path + '?' + new URLSearchParams(scope)) : {};
    if (!ctx.container.isConnected) return;
    function choices(name, rows, value = person[name] || '', attrs = {}) {
      const pairs = rows.map(row => [String(row.code ?? row.id), row.name]);
      if (value && !pairs.some(([key]) => key === value)) pairs.push([value, value]);
      return select([['', '미입력'], ...pairs], value, { name, ...attrs });
    }

    const addDistrictPicker = !daily && !id && options.districts.length > 1;
    const worker = memberPicker(ctx, options.members, person, !id);
    const picker = addDistrictPicker ? select(options.districts.map(row => [
      JSON.stringify([row.regionCode, row.districtCode]), [row.regionName, row.name].filter(Boolean).join(' / '),
    ]), JSON.stringify([scope.regionCode, scope.districtCode])) : null;
    let rosterReady = true;
    let sequence = 0;
    picker?.addEventListener('change', async () => {
      const revision = ++sequence;
      [scope.regionCode, scope.districtCode] = JSON.parse(picker.value);
      rosterReady = false;
      worker.button.disabled = true;
      worker.setMembers([]);
      try {
        const updated = await getOptions();
        if (sequence !== revision) return;
        worker.setMembers(updated.members);
        rosterReady = true;
      } catch (error) {
        if (sequence === revision) ctx.toast(errorMessage(error), 'error');
      } finally {
        if (sequence === revision) worker.button.disabled = false;
      }
    });

    const text = (key, label, attrs = {}) => field(label, input(key, person[key] ?? '', attrs));
    const originalFailDate = String(person.failDate || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    const originalStage = person.stageCode || options.stages[0]?.code || '';
    const stage = choices('stageCode', options.stages, originalStage, { disabled: Boolean(originalFailDate), required: true });
    const stageDate = input('stageApplyDate', daily ? date : '', { type: 'date', max: date, readOnly: daily });
    const stageDateField = field('단계 상신일', stageDate, '비우면 기준일을 사용합니다.');
    const lifecycle = select([['active', '아니오 · 진행'], ['dropped', '예 · 탈락']], originalFailDate ? 'dropped' : 'active');
    const failDate = input('failDate', originalFailDate || (daily ? date : ''), { type: 'date', max: date, readOnly: daily });
    const failDateField = field('탈락일자 *', failDate);
    const returnDate = input('returnDate', date, { type: 'date', min: originalFailDate || undefined, max: date, readOnly: daily });
    const returnDateField = field('복귀일 *', returnDate, '이전 탈락 이력은 보존합니다.');
    function syncDates() {
      stageDateField.hidden = stageDate.disabled = stage.value === originalStage;
      const dropped = lifecycle.value === 'dropped';
      failDateField.hidden = failDate.disabled = !dropped;
      failDate.required = dropped;
      const returning = !dropped && Boolean(originalFailDate);
      returnDateField.hidden = returnDate.disabled = !returning;
      returnDate.required = returning;
    }
    stage.addEventListener('change', syncDates);
    lifecycle.addEventListener('change', syncDates);
    syncDates();

    const fields = [
      ...(daily?[h('p',{class:'target-editor-full muted',text:'구역 일보 확정 시 대상자 관리에 반영됩니다. 이 일보의 변경 되돌리기는 해당 대상자의 미확정 변경 전체를 취소합니다.'})]:[]),
      field(id && !person.findDate ? '찾은 날짜 · 원본 미기록' : '찾은 날짜 *',
        input('findDate', id ? person.findDate || '' : date, { type: 'date', max: date,
          required: !id || Boolean(person.findDate), readOnly: daily && Boolean(id) })),
      ...targetInformationFields(person,options,{maskedPhone:!daily&&Boolean(id)}),
      h('div', { class: 'target-editor-assignment' }, worker.element, picker && field('구역', picker)),
      field('단계 *', stage), stageDateField,
      h('fieldset', { class: 'target-editor-milestones' }, h('legend', { text: '단계별 최초 도달일' }),
        h('div', { class: 'grid2' }, visibleMilestones.map(([key, label]) => text(key, label, {
          type: 'date', ...(daily ? { min: date, max: date, readOnly: Boolean(person[key] && person[key] !== date) } : {}),
        })))),
      text('dropReason', '탈락 사유', { maxlength: 255 }), text('teacher', '교사', { maxlength: 100 }),
      field('탈락 여부 *', lifecycle), failDateField, returnDateField,
      h('div', { class: 'target-editor-full' }, field('메모', h('textarea', {
        name: 'notes', maxlength: 250, rows: 2, text: person.notes || '',
      }))),
    ];

    editor(ctx, id ? '대상자 수정' : '대상자 등록', fields, async values => {
      if (!rosterReady) throw new Error('구역 명부를 불러온 뒤 저장해 주세요.');
      if (!id && !worker.selected.value) throw new Error('인도자를 선택해 주세요.');
      const body = { ...values, ...scope, revision: person.revision };
      if (requestId) body.requestId = requestId;
      for (const [key] of visibleMilestones) if ((body[key] || '') === (person[key] || '')) delete body[key];
      if (!body.stageApplyDate) delete body.stageApplyDate;
      if ((body.dropReason || '') === (person.dropReason || '')) delete body.dropReason;
      const editedFailDate = body.failDate || '';
      if (editedFailDate !== originalFailDate) body.failDate = editedFailDate;
      else delete body.failDate;
      if (id && (body.phone || '') === (person.phone || '')) delete body.phone;
      if (id) await ctx.api.put(path, body); else await ctx.api.post(path, body);
    }, refresh, { framed: true,submitText:daily?'일보에 임시 저장':'저장' });
  } catch (error) { ctx.toast(errorMessage(error), 'error'); }
}
