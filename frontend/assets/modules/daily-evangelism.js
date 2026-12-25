import { badge, clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { programLinkAttrs } from '../js/app-route.js';
import { preserveScrollPosition } from '../js/scroll-position.js';
import { openTargetEditor } from './target-editor.js';
import { action, anyText, districtKey, districtSelect, editor, input } from './business-ui.js';
import { calendarPeriod, reportScopeFromQuery } from './report-view.js';
import { deletionList, submitDeletion } from './daily-deletions.js';
import { styleStatusTabs } from './status-tabs.js';
import { activityButtons } from './daily-activity-buttons.js';
import { cumulativeExportScope } from './daily-cumulative-export-scope.js';
import { regionalReportText } from './daily-report-text.js';
import { dailyQualificationButton } from './daily-qualification.js';

const API = '/api/programs/dailyEvangelism';
const ACTIVITY = [['1', '적극적 활동자'], ['2', '전도비 후원자'], ['3', '소극적 활동자'], ['4', '비활동자']];
const VIEWS = [['activities', '구성원 활동'], ['targets', '대상자'], ['report', '일보·주간 보고'], ['deletions','삭제 내역']];
const TARGET_ACTION = { NEW: '신규 등록', STAGE: '단계 변경', DROP: '탈락', RETURN: '복귀', DETAIL: '정보 수정' };
const changeKind = row => row.action === 'STAGE' && !row.toStage ? 'RETURN' : row.action;
const seoulDay = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const count = (value) => value == null ? '—' : value.toLocaleString('ko-KR');
const difference = (value) => value > 0 ? '+' + count(value) : count(value);
// Keep these destinations in the stage editor, outside the daily roster and its totals.
const submissionOnly = (code, name) => ['SC', 'SD'].includes(code)
  || ['신카접수', '수강신청서', '수신서', '센터등록'].includes((name || '').replace(/\s/g, ''));
const teacherStage = stage => ['CA','HB','HA','YD','BC','BB','BA','BS','SC','SD'].includes(stage?.code)
  || ['찾A','합B','합A','육따','영따','따기','복C','복B','복A','복음방','복신','신카접수','수강신청서','수신서','센터등록']
    .map(value => value.toUpperCase()).includes((stage?.name || '').replace(/\s/g,'').toUpperCase());

function heading(title, ...content) {
  const counts=content.filter(node=>node?.classList?.contains('table-title-count'));
  return h('div', { class: 'daily-report-heading' }, h('div',{class:'table-section-title'},h('h3', { text: title, tabindex: '-1' }),counts), content.filter(node=>!counts.includes(node)));
}

function scopeQuery(scope) {
  return new URLSearchParams(Object.entries(scope).filter(([, value]) => value));
}

function dateRange({ from, to }) {
  return from === to ? from : `${from} ~ ${to}`;
}

export async function mount(ctx) {
  if (!document.getElementById('daily-evangelism-style')) {
    document.head.append(h('link', { id: 'daily-evangelism-style', rel: 'stylesheet', href: '/assets/css/daily-evangelism.css' }));
  }
  ctx.container.classList.add('daily-evangelism');

  const routed = reportScopeFromQuery(ctx.initialQuery);
  const remembered = ctx.viewState?.get('daily.scope',{}) || {};
  let previous = {};
  try { const [regionCode,districtCode]=JSON.parse(remembered.district || '[]');
    previous=reportScopeFromQuery(new URLSearchParams({date:remembered.date || '',regionCode:regionCode || '',districtCode:districtCode || ''}));
  } catch {}
  if(ctx.me?.dataScope?.type==='ORG'&&previous.districtCode&&!ctx.me.dataScope.districts?.some(row=>
    row.regionCode===previous.regionCode&&row.districtCode===previous.districtCode)){
    previous={date:previous.date};
  }
  const initial = {date:routed.date || previous.date,regionCode:routed.districtCode?routed.regionCode:previous.regionCode,
    districtCode:routed.districtCode || previous.districtCode};
  const initialView = ctx.initialQuery?.get('tab') || ctx.viewState?.get('daily.view','activities');
  const initialTarget = ctx.initialQuery?.get('targetId') || '';
  let scope = { date: initial.date || seoulDay(), regionCode: initial.districtCode ? initial.regionCode : '',
    districtCode: initial.districtCode };
  let context;
  let deletionRows=null;
  let deletionRequest;
  let holdRows=null;
  let holdRequest;
  let holdOpen=false;
  let loadVersion=0;
  let confirmations={regions:[]};
  const isAdmin=Boolean(ctx.me?.admin);
  const views = VIEWS.filter(([key]) => key !== 'deletions' || isAdmin)
    .map(([key,label])=>[key,key==='report'&&!isAdmin?'일일 보고':label]);
  let view = views.some(([key]) => key === initialView) ? initialView : 'activities';
  ctx.viewState?.set('daily.view', view);
  let loading = false;
  let restoreScopeRecovery=!ctx.initialQuery?.size&&Boolean(previous.date||previous.districtCode);
  let saving = false;
  let lastSave = '';
  let targetSearch = '';
  let focusedTarget = initialView === 'targets' && initial.districtCode && /^[1-9][0-9]{0,18}$/.test(initialTarget) ? initialTarget : '';
  let reportRequest = 0;
  const writeGranted = Boolean(ctx.permissions?.write);
  let canWrite = writeGranted;
  const canExport = isAdmin && Boolean(ctx.permissions?.export);
  const canRegionalText = isAdmin && ctx.me?.dataScope?.type === 'ALL';
  const activityDraft = new Map();
  let editedActivities = false;
  ctx.setLeaveGuard?.(() => !saving && (!editedActivities || !activityDraft.size ||
    confirmAction('저장하지 않은 구성원 활동을 버리고 이동할까요?')), () => editedActivities && activityDraft.size > 0);
  const historicalCutoff = ({ date = scope.date, latestConfirmedDate } = {}) =>
    latestConfirmedDate && date < latestConfirmedDate ? latestConfirmedDate : null;
  const activityOptions = () => context?.activityOptions?.length
    ? context.activityOptions.map(({ status, name }) => [String(status), name]) : ACTIVITY;
  const date = input('date', scope.date, { type: 'date', required: true });
  const district = districtSelect([], 'district', '', '구역을 선택하세요');
  let scopeBinding;
  district.required = true;
  const districtField = field('구역', district);
  districtField.classList.add('daily-district-field');
  const status = h('div', { role: 'status' });
  const content = h('div', { id: 'daily-report-content', class: 'daily-report-view', role: 'tabpanel' });
  const query = h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '조회');
  const setDay = kind => {
    date.value=calendarPeriod(kind,0,seoulDay())[0];
    date.dispatchEvent(new Event('input',{bubbles:true}));
    if(district.value)filter.requestSubmit();
  };
  const today = action('오늘', () => setDay('today'), 'ghost');
  const yesterday = action('어제', () => setDay('yesterday'), 'ghost');
  const filter = h('form', { class: 'panel daily-report-scope', 'aria-label': '일보 조회 조건', onsubmit: (event) => {
    event.preventDefault();
    if (!district.value || saving || loading) return;
    const [regionCode, districtCode] = JSON.parse(district.value);
    const sameScope = date.value === scope.date && regionCode === scope.regionCode && districtCode === scope.districtCode;
    if (!sameScope) focusedTarget = '';
    scopeBinding?.capture();
    void load({ date: date.value, regionCode, districtCode }, { keepDraft: sameScope });
  } }, field('일보 일자', date), districtField, h('div', { class: 'daily-report-filter-actions' }, yesterday, today, query));
  const confirmation = h('div', {class:'daily-confirm-controls'});
  const tabButtons = views.map(([key, label], index) => h('button', { type: 'button', id: `daily-report-tab-${key}`,
    class: 'btn', role: 'tab', 'aria-controls': content.id, onclick: () => activateTab(index),
    onkeydown: (event) => {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      const next = move ? (index + move + views.length) % views.length : { Home: 0, End: views.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activateTab(next, true);
    } }, icon({ activities: 'activity', targets: 'people', report: 'file', deletions:'file' }[key]), label));
  const tabs = h('div', { class: 'daily-report-tabs', role: 'tablist', 'aria-label': '전도 일보 보기' }, tabButtons);
  styleStatusTabs(tabs);
  clear(ctx.container).append(filter, status, confirmation, tabs, content);

  function activateTab(index, focus = false) {
    if (loading || saving) return;
    const [key] = views[index];
    if (view !== key) {
      view = key;
      ctx.viewState?.set('daily.view',key);
      renderView();
    }
    if (focus) tabButtons[index].focus();
  }

  function renderControls() {
    const districts = (context?.districts || []).map((row) => ({ ...row, districtName: row.name }));
    district.replaceChildren(...districtSelect(districts, 'district', districtKey(scope), '구역을 선택하세요').children);
    district.value = districtKey(scope);
    date.value = scope.date;
    scopeBinding=ctx.viewState?.bind('daily.scope',{date,district});
  }

  function setScopeControlsDisabled(value) {
    date.disabled = district.disabled = query.disabled = today.disabled = yesterday.disabled = value;
    for (const button of tabButtons) button.disabled = value;
  }

  function setLoading(value) {
    loading = value;
    setScopeControlsDisabled(value || saving);
    content.setAttribute('aria-busy', String(value));
    content.inert = value;
    confirmation.inert=value;
  }

  function setContext(data) {
    context = data;
    canWrite = writeGranted && (data.writable ?? true) && (isAdmin || !data.confirmed);
    if (!canWrite) activityDraft.clear();
  }

  function load(next = scope, options = {}) {
    return preserveScrollPosition(ctx.container, () => loadContext(next, options));
  }

  async function loadContext(next, { chooseSingleDistrict = false, keepDraft = false } = {}) {
    // 구역 이동은 저장 없이 바로 조회한다. 이전 활동 초안은 새 구역 조회가 성공한 뒤 비운다.
    const changingDateOnly = next.date !== scope.date && districtKey(next) === districtKey(scope);
    if (changingDateOnly && activityDraft.size && !keepDraft && !confirmAction('저장하지 않은 구성원 활동이 있습니다. 저장하지 않고 다른 일자로 이동하시겠습니까?')) {
      renderControls();
      return;
    }
    const hadContext = Boolean(context);
    setLoading(true);
    status.replaceChildren(notice('info', '전도 일보를 조회하는 중입니다.'));
    try {
      const canRecover=restoreScopeRecovery;
      restoreScopeRecovery=false;
      let data;
      try{data=await ctx.api.get(API + '/data/context?' + scopeQuery(next));}
      catch(error){
        if(!canRecover||![400,403].includes(error.status))throw error;
        ctx.viewState?.set('daily.scope',{});
        next={date:seoulDay(),regionCode:'',districtCode:''};
        chooseSingleDistrict=true;
        data=await ctx.api.get(API + '/data/context?' + scopeQuery(next));
        ctx.toast?.('저장한 조회 범위를 복원할 수 없어 오늘 기준으로 조회했습니다.','info');
      }
      if (chooseSingleDistrict && data.districts.length === 1) {
        const { regionCode, districtCode } = data.districts[0];
        next = { date: data.date, regionCode, districtCode };
        data = await ctx.api.get(API + '/data/context?' + scopeQuery(next));
      }
      const progress=await ctx.api.get(API+'/data/confirmations?'+scopeQuery({date:data.date}));
      confirmations=progress;
      ++loadVersion;
      deletionRows=holdRows=null;
      deletionRequest=holdRequest=null;
      holdOpen=false;
      setContext(data);
      scope = { ...next, date: data.date };
      if (!keepDraft) {
        editedActivities = false;
        activityDraft.clear();
        if (canWrite && !data.confirmed) {
          for (const member of data.members) {
            if (member.status == null) activityDraft.set(member.employeeId, '4');
          }
        }
        lastSave = '';
        targetSearch = '';
      }
      clear(status);
      renderControls();
      await renderView();
    } catch (error) {
      status.replaceChildren(notice('error', errorMessage(error)),
        action('다시 시도', () => load(next, { chooseSingleDistrict, keepDraft })));
      if (hadContext) renderControls();
      else clear(content);
    } finally {
      setLoading(false);
    }
  }

  function renderActivities() {
    const total = context.members.length;
    const saveStatus = h('div', { class: 'daily-save-message', role: 'status', tabindex: '-1',
      text: activityDraft.size ? `${count(activityDraft.size)}명 변경` : lastSave || '변경 사항 없음' });
    const progress = h('progress', { max: Math.max(total, 1), 'aria-label': '활동 상태 기록률' });
    const completion = h('strong');
    const fields = [];
    const save = h('button', { type: 'submit', class: 'btn primary', text: '활동 상태 저장', disabled: !total });
    const selectedDistrict = context.districts.find(row => row.regionCode === scope.regionCode && row.districtCode === scope.districtCode);
    const saveScope = h('small', { class: 'daily-save-scope', text: [scope.date, selectedDistrict?.name].filter(Boolean).join(' · ') });
    const entries = [];
    const selectAll = canWrite ? h('input', { type:'checkbox', 'aria-label':'조회된 구성원 전체 선택' }) : null;
    const selectedCount = h('span', { class:'daily-roster-selected-count', role:'status' });
    const bulkOptions = activityOptions().filter(([code]) => ['1','2','3','4'].includes(code));
    const bulkType = canWrite ? select([['','활동 종류 선택'], ...bulkOptions.map(([code,label]) => [code,code+' · '+label])], '',
      { 'aria-label':'일괄 적용 활동 종류' }) : null;
    const apply = canWrite ? action('선택 적용', () => {
      if (saving || loading || !bulkOptions.some(([code]) => code === bulkType.value)) return;
      const selected = entries.filter(entry => !entry.row.hidden && entry.check.checked);
      if (!selected.length) return;
      for (const entry of selected) {
        entry.current = bulkType.value;
        updateEntry(entry);
      }
      updateDraftStatus();
    }, 'primary') : null;
    if (canWrite) {
      fields.push(selectAll, bulkType, apply);
      selectAll.addEventListener('change', () => {
        for (const entry of entries) if (!entry.row.hidden) entry.check.checked = selectAll.checked;
        updateSelection();
      });
      bulkType.addEventListener('change', updateSelection);
    }

    function updateSelection() {
      if (!canWrite) return;
      const visible = entries.filter(entry => !entry.row.hidden);
      const selected = visible.filter(entry => entry.check.checked).length;
      selectedCount.textContent = `선택 ${count(selected)}명`;
      selectAll.checked = visible.length > 0 && selected === visible.length;
      selectAll.indeterminate = selected > 0 && selected < visible.length;
      selectAll.disabled = saving || !visible.length;
      apply.disabled = saving || !selected || !bulkType.value;
    }

    function updateEntry(entry) {
      editedActivities = true;
      if (entry.current === entry.stored) activityDraft.delete(entry.member.employeeId);
      else activityDraft.set(entry.member.employeeId, entry.current);
      entry.row.dataset.edited = String(entry.current !== entry.stored);
      entry.choices?.setValue(entry.current);
      entry.changed.hidden = entry.current === entry.stored;
    }

    function updateDraftStatus() {
      save.disabled = saving || !total;
      saveStatus.textContent = activityDraft.size ? `${count(activityDraft.size)}명 미저장` : lastSave || '변경 사항 없음';
      const label = tabButtons[0].querySelector(':scope > span');
      if (label) label.textContent = activityDraft.size ? `구성원 활동 (${count(activityDraft.size)})` : VIEWS[0][1];
      updateProgress();
    }

    function updateProgress() {
      const recorded = context.members.filter(({ employeeId, status }) => activityDraft.has(employeeId)
        ? activityDraft.get(employeeId) !== '' : status != null).length;
      progress.value = recorded;
      completion.textContent = `${count(recorded)} / ${count(total)}명 기록`;
    }

    const rows = context.members.map((member) => {
      const stored = member.status == null ? '' : String(member.status);
      const current = activityDraft.has(member.employeeId) ? activityDraft.get(member.employeeId) : stored;
      let entry;
      const choices = canWrite ? activityButtons({ name: member.name, options: bulkOptions, value: current,
        onchange: value => {
          if (saving || loading) return;
          entry.current = value;
          updateEntry(entry);
          updateDraftStatus();
        } }) : null;
      const value = choices?.element || h('span', { class: 'badge', text: activityOptions().find(([key]) => key === stored)?.[1] || '미기록' });
      const check = canWrite ? h('input', { type:'checkbox', 'aria-label':member.name+' 선택', onchange:updateSelection }) : null;
      const changed = h('small', { class: 'daily-roster-edited', text: '미저장', hidden: current === stored });
      const row = h('li', { 'data-edited': String(current !== stored) },
        check ? h('label', { class:'daily-roster-check' }, check) : null,
        h('div', { class:'daily-roster-name' }, h('strong', { text: member.name }),
        member.className ? h('span', { class: 'muted', text: member.className }) : null, changed), value);
      entry = { member, stored, current, choices, check, row, changed };
      entries.push(entry);
      if (canWrite) {
        fields.push(check);
      }
      return row;
    });
    updateDraftStatus();
    updateSelection();
    const bulk = canWrite && rows.length ? h('details', { class: 'daily-roster-bulk-tools' },
      h('summary', { text: '여러 명 한꺼번에 변경' }),
      h('div', { class:'daily-roster-bulk' }, field('활동 종류', bulkType), apply),
      h('p', { class:'muted daily-roster-bulk-help', text:'구성원을 체크하고 선택 적용을 누르세요. 마지막에 활동 상태를 저장하면 반영됩니다.' })) : null;
    const form = h('form', { class: 'daily-activity-form', onsubmit: async (event) => {
      event.preventDefault();
      if (!canWrite || saving || loading || !total) return;
      saving = true;
      setScopeControlsDisabled(true);
      confirmation.inert = true;
      save.disabled = true;
      save.textContent = '저장 중…';
      form.setAttribute('aria-busy', 'true');
      saveStatus.textContent = `전체 ${count(total)}명 저장 중…`;
      for (const control of fields) control.disabled = true;
      for (const entry of entries) entry.choices?.setDisabled(true);
      try {
        const activities = context.members.map(({ employeeId, status }) => ({
          employeeId, status: Number((activityDraft.has(employeeId) ? activityDraft.get(employeeId) : status) || '4'),
        }));
        await preserveScrollPosition(ctx.container, async () => {
          setContext(await ctx.api.put(API + '/data/activities', { ...scope, activities }));
          activityDraft.clear();
          editedActivities = false;
          lastSave = `전체 ${count(activities.length)}명 저장됨`;
          ctx.toast?.(lastSave, 'ok');
          saving = false;
          await renderView();
          content.querySelector('.daily-save-message')?.focus({ preventScroll: true });
        });
      } catch (error) {
        saveStatus.replaceChildren(notice('error', errorMessage(error)));
        save.disabled = false;
        save.textContent = '활동 상태 저장';
      } finally {
        saving = false;
        setScopeControlsDisabled(loading);
        confirmation.inert = loading;
        if (form.isConnected) {
          form.removeAttribute('aria-busy');
          for (const control of fields) control.disabled = false;
          for (const entry of entries) entry.choices?.setDisabled(false);
          updateSelection();
        }
      }
    } }, canWrite && rows.length ? h('div', { class: 'daily-save-bar' }, h('div', {}, saveScope, saveStatus), save) : null,
    rows.length ? h('div', { class: 'daily-roster-toolbar' },
      h('div', { class: 'daily-roster-progress' }, completion, progress)) : null,
    canWrite && rows.length ? h('p', { class: 'muted daily-roster-tap-help', text: '활동 종류를 누르고 저장하세요.' }) : null,
    bulk, canWrite && rows.length ? h('div', { class:'daily-roster-selection' },
      h('label', {}, selectAll, h('span', { text:'조회된 구성원 전체 선택' })), selectedCount) : null,
    rows.length ? h('ul', { class: 'daily-report-list daily-roster'+(canWrite?' daily-roster-selectable':'') }, rows) : h('p', { class: 'daily-empty', text: '선택한 일자의 구역 명부가 없습니다.' }));
    if (bulk) bulk.addEventListener('toggle', () => {
      form.classList.toggle('daily-roster-bulk-open', bulk.open);
      if (!bulk.open) {
        for (const entry of entries) if (entry.check) entry.check.checked = false;
        updateSelection();
      }
    });
    return h('section', { class: 'panel daily-activity-panel' }, heading('구성원 활동 상태'), form);
  }

  function editTarget(kind, target) {
    if (kind === 'new' || kind === 'create' || kind === 'edit') {
      return openTargetEditor(ctx,scope,target?.personId,() => load(scope, {keepDraft:true}));
    }
    const dropping = kind === 'drop';
    const alternatives = context.stages.filter(stage => stage.code !== target.stageCode).map(stage => [stage.code, stage.name]);
    const stageControl = dropping ? null : select([['', '단계 선택'], ...alternatives], '', { name: 'stageCode', required: true });
    const control = dropping
      ? field('탈락 사유', h('input', { type: 'text', name: 'dropReason', required: true, maxlength: 255 }))
      : field('전도 단계', stageControl);
    const teacher = input('teacher', target.teacher || '', { maxlength:100, autocomplete:'off' });
    const teacherField = field('교사명', teacher);
    const updateTeacher = () => {
      const visible = !dropping && teacherStage(context.stages.find(stage => stage.code === stageControl.value));
      teacherField.hidden = !visible;
      teacher.disabled = !visible;
    };
    stageControl?.addEventListener('change', updateTeacher);
    updateTeacher();
    editor(ctx, dropping ? '대상자 탈락' : '전도 단계 변경', [
      h('p', { class: 'muted', text: [target.name, target.stageName].filter(Boolean).join(' · ') }), control,
      !dropping ? teacherField : null,
      h('p',{class:'muted',text:targetDraftHelp()}),
    ], values => ctx.api.put(API + '/data/targets/' + encodeURIComponent(target.personId),
      { ...scope, ...values, revision: target.revision }), () => load(scope, { keepDraft: true }),{submitText:'일보에 임시 저장'});
  }

  function renderHoldPanel() {
    if (!scope.districtCode) return null;
    const version=loadVersion, selected={...scope};
    const cutoff = historicalCutoff(context);
    const total=h('span',{class:'muted daily-held-count','aria-live':'polite',text:holdRows?count(holdRows.length)+'건':'조회 중…'});
    const body=h('div',{class:'daily-held-body',role:'status'});
    const panel=h('details',{class:'panel daily-held-panel',open:holdOpen},
      h('summary',{},h('strong',{text:'구역 보류함'}),total),body);
    async function populate(){
      if(!panel.isConnected)return;
      body.replaceChildren(notice('info','구역 보류함을 조회하는 중입니다.'));
      body.setAttribute('aria-busy','true');
      try{
        if(!holdRows){
          const request=holdRequest ||= ctx.api.get(API+'/data/holds?'+scopeQuery({regionCode:selected.regionCode,districtCode:selected.districtCode}));
          const data=await request;
          if(version!==loadVersion||!ctx.container.isConnected)return;
          holdRows=data.items||[];
        }
        if(!panel.isConnected)return;
        total.textContent=count(holdRows.length)+'건';
        const restoreHelp = cutoff ? '최신 확정일 이전의 일보에서는 보류 내역을 조회할 수 있습니다.' : '구역에서 직접 보류한 건은 오늘 날짜로 복귀하거나 삭제할 수 있습니다.';
        body.replaceChildren(h('p',{class:'muted',text:restoreHelp+' 관리자승인 대기중인 신청은 조회만 가능하며 신청서 검토·배정에서 관리합니다.'}),
          holdRows.length?h('ul',{class:'daily-report-list'},holdRows.map(held=>h('li',{},
        h('div',{},h('strong',{text:held.name}),badge(held.kind==='QUALIFICATION_PENDING'?'관리자승인 대기중':'보류','warn'),h('span',{class:'muted',text:(held.kind==='QUALIFICATION_PENDING'?'신청일 ':'보류일 ')+held.date}),
          held.reason?h('p',{class:'daily-held-reason',text:held.kind==='QUALIFICATION_PENDING'?'관리자 검토 후 승인되면 찾B로 등록됩니다.':held.reason}):null),
        held.kind==='QUALIFICATION_PENDING' ? (ctx.me?.permissions?.applicationReview?.write ? h('a',{
          class:'btn small',text:'관리자 검토',...programLinkAttrs('applicationReview',{applicationId:held.applicationId})}):null)
          : writeGranted&&context.writable!==false&&!cutoff&&held.canResubmit?h('div',{class:'actions'},
            action('찾B로 복귀',()=>restoreHold(held),'small primary'),
            action('삭제',()=>deleteHold(held,panel,populate),'small danger')):null))):notice('info','구역 보류 또는 관리자승인 대기중인 대상자가 없습니다.'));
      }catch(error){
        if(version!==loadVersion)return;
        holdRequest=null;
        if(!panel.isConnected)return;
        total.textContent='조회 실패';
        body.replaceChildren(notice('error',errorMessage(error)),action('보류함 다시 조회',()=>void populate(),'small'));
      }finally{body.removeAttribute('aria-busy');}
    }
    panel.addEventListener('toggle',()=>{if(panel.isConnected){holdOpen=panel.open;if(panel.open)void populate();}});
    queueMicrotask(()=>void populate());
    return panel;
  }

  async function deleteHold(held,panel,populate){
    if(!confirmAction(held.name+' ('+held.date+') 보류 건을 삭제할까요?\n보류함에서 사라지고 여기서 다시 복귀할 수 없습니다. 기존 신청서와 이력은 유지됩니다.'))return;
    panel.inert=true;
    try{
      await ctx.api.del(API+'/data/holds/'+encodeURIComponent(held.holdId),{revision:held.revision});
      ctx.toast?.('구역 보류함에서 삭제했습니다.','success');
    }catch(error){ctx.toast(errorMessage(error),'error');}
    if(panel.isConnected){
      holdRows=holdRequest=null;
      panel.inert=false;
      await populate();
    }
  }

  async function restoreHold(held){
    if(!confirmAction(held.name+' 대상을 오늘('+seoulDay()+') 날짜의 찾B로 복귀하시겠습니까?'))return;
    const request={requestId:crypto.randomUUID(),revision:held.revision};
    try{
      const result=await ctx.api.post(API+'/data/holds/'+encodeURIComponent(held.holdId)+'/restore',request);
      ctx.toast?.('구역 보류함에서 찾B로 복귀했습니다.','success');
      const sameDay=scope.date===result.date;
      if(!sameDay&&activityDraft.size){
        ctx.toast?.('오늘 날짜로 복귀했습니다. 작성 중인 활동 상태는 유지했습니다. 오늘 일자로 조회하면 대상자를 볼 수 있습니다.','info');
        await load(scope,{keepDraft:true});
      }else await load({...scope,date:result.date,regionCode:result.regionCode,districtCode:result.districtCode},{keepDraft:sameDay});
    }catch(error){ctx.toast(errorMessage(error),'error');await load(scope,{keepDraft:true});}
  }

  function holdTarget(target){
    const reason=h('textarea',{maxlength:500,rows:3,placeholder:'보류 사유 (선택)'}),feedback=h('div',{role:'status'}),
      submit=h('button',{type:'submit',class:'btn primary',text:'보류'}),cancel=action('닫기',()=>dialog.close()),
      fields=h('fieldset',{class:'resubmission-fields'},
        h('p',{text:scope.date+' · '+target.name}),
        h('p',{class:'muted',text:'현재 신규 찾B를 구역 보류함으로 옮깁니다. 보류함에서 복귀하면 복귀 당일의 찾B로 등록됩니다.'}),field('보류 사유 (선택)',reason));
    const heldScope={...scope};let request=null,busy=false;
    const form=h('form',{class:'resubmission-form',onsubmit:async event=>{
      event.preventDefault();if(busy)return;
      request ||= {...heldScope,revision:target.revision,reason:reason.value.trim(),requestId:crypto.randomUUID()};
      busy=true;fields.disabled=true;submit.disabled=true;cancel.disabled=true;clear(feedback);
      try{
        await ctx.api.post(API+'/data/targets/'+encodeURIComponent(target.personId)+'/hold',request);
        dialog.close();ctx.toast?.('보류건으로 이동했습니다. 원본과 이력은 보관합니다.','success');
        await load(heldScope,{keepDraft:true});
      }catch(error){
        const uncertain=!error.status||error.status>=500;
        if(!uncertain){request=null;fields.disabled=false;}
        clear(feedback).append(notice('error',errorMessage(error)));
        if(uncertain)feedback.append(h('p',{class:'muted',text:'완료 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도하면 중복 처리를 방지합니다.'}));
        submit.textContent=uncertain?'같은 요청으로 재시도':'보류';submit.disabled=false;
      }finally{busy=false;cancel.disabled=false;}
    }},fields,feedback,h('div',{class:'actions'},cancel,submit));
    const dialog=h('dialog',{class:'panel daily-resubmission-dialog','aria-label':'신규 찾B 보류',oncancel:event=>{if(busy)event.preventDefault();},onclose:()=>dialog.remove()},
      h('h3',{text:'신규 찾B 보류'}),form);
    ctx.container.append(dialog);dialog.showModal();reason.focus();
  }

  function renderTargets() {
    const search = input('q', targetSearch, { type: 'search', placeholder: '이름 또는 단계 검색', maxlength: 100 });
    const destination = h('div');
    const resultCount = h('span', { class: 'table-title-count', role: 'status' });
    const addTarget = canWrite ? action('대상자 등록', () => editTarget('create'), 'primary') : null;
    if (addTarget) {
      addTarget.prepend(icon('plus'));
      addTarget.disabled = !context.stages.length || !context.members.length;
    }
    const submissionCodes = new Set(context.stages.filter(stage => submissionOnly(stage.code, stage.name)).map(stage => stage.code));
    const rosterStages = context.stages.filter(stage => !submissionCodes.has(stage.code));
    const targets = context.targets.filter(target => !focusedTarget || target.personId === focusedTarget);
    const outsideRoster = target => submissionCodes.has(target.stageCode) || submissionOnly(target.stageCode, target.stageName);
    const submitted = canWrite ? targets.filter(target => outsideRoster(target) && target.status !== 'DROPPED') : [];
    const rows = targets.filter(target => !outsideRoster(target)).map((target) => {
      const dropped = target.status === 'DROPPED';
      const changed = context.changedTargets?.includes(target.personId);
      const newFinding = target.stageCode === 'CB' && target.reportGroup === 'NEW' && !dropped;
      const decision = newFinding && context.qualificationDecisions?.[target.personId];
      const requestable = canWrite && newFinding;
      const holdable = canWrite && newFinding;
      const actions = canWrite || requestable ? h('div', { class: 'actions daily-report-target-actions' },
        canWrite ? action('정보 수정', () => editTarget('edit',target), 'small') : null,
        canWrite && !dropped && context.stages.some(({ code }) => code !== target.stageCode) ? action('단계 변경', () => editTarget('stage', target), 'small') : null,
        canWrite && !dropped && !holdable ? action('탈락', () => editTarget('drop', target), 'small danger') : null,
        holdable?action('보류',()=>holdTarget(target),'small'):null,
        requestable ? action('삭제',()=>submitDeletion(ctx,scope,target,()=>load(scope,{keepDraft:true})),'small danger') : null) : null;
      const stage = target.stageName ? badge(target.stageName, 'workflow-stage stage-tone-' +
        (Math.max(0, context.stages.findIndex(({ code }) => code === target.stageCode)) % 5)) : null;
      return [target, h('li', {}, h('div', {}, h('strong', { text: target.name }), stage,
        decision ? dailyQualificationButton(ctx,target,decision,
          API + '/data/targets/' + encodeURIComponent(target.personId) + '/qualification?' + scopeQuery(scope)) : null,
        changed ? badge('변경됨', 'warn') : null,
        target.introducer ? h('span', { class: 'muted', text: `인도자 ${target.introducer}` }) : null,
        target.findDate ? h('span', { class: 'muted', text: target.findDate }) : null,
        dropped && target.dropReason ? h('span', { class: 'muted', text: target.dropReason }) : null), actions)];
    });

    function filterTargets() {
      const results = rows.filter(([target]) => anyText(target, search.value, ['name', 'introducer', 'stageName', 'dropReason']));
      resultCount.textContent = `${count(results.length)}명`;
      const kinds = [['NEW','신규'],['KEEP','유지'],['DROP','탈락']];
      const groups = new Map(rosterStages.map(stage => [stage.code, { label: stage.name, rows: [] }]));
      for (const [target, row] of results) {
        if (!groups.has(target.stageCode)) groups.set(target.stageCode, {label:target.stageName || '단계 미지정',rows:[]});
        groups.get(target.stageCode).rows.push({row,kind:target.reportGroup || (target.status === 'DROPPED' ? 'DROP' : 'KEEP')});
      }
      clear(destination);
      // Allow a subsequent SC → SD submission or a correction without a second roster.
      const query = search.value.trim();
      const matches = submitted.filter(target => focusedTarget || (query && target.name === query));
      resultCount.hidden = !results.length && matches.length > 0;
      for (const target of matches) {
        const label = [target.name, target.introducer, target.findDate, target.stageName].filter(Boolean).join(' · ');
        destination.append(action(label + ' 단계 변경', () => editTarget('stage', target), 'small'));
      }
      for (const group of groups.values()) {
        if (!group.rows.length && (search.value.trim() || focusedTarget)) continue;
        const sections = kinds.map(([code,label]) => ({code,label,entries:group.rows.filter(item=>item.kind === code)}));
        destination.append(h('details',{open:Boolean(group.rows.length),class:'daily-stage-results'},
          h('summary',{},h('span',{class:'daily-stage-title'},h('strong',{text:group.label}),
            h('span',{class:'daily-stage-total',text:'전체 '+count(group.rows.length)+'명'}),
            h('span',{class:'daily-stage-counts'},sections.map(({code,label,entries})=>
              h('span',{class:'daily-stage-count daily-stage-count-'+code.toLowerCase(),text:label+' '+count(entries.length)+'명'}))))),
          sections.filter(({entries})=>entries.length).map(({label,entries})=>h('section',{class:'daily-stage-group'},
            h('h4',{text:label + ' ' + count(entries.length) + '명'}), h('ul',{class:'daily-report-list'},entries.map(item=>item.row))))));
      }
      if (!results.length && !matches.length) destination.append(notice('info', focusedTarget ? '선택한 대상자를 현재 구역에서 찾을 수 없습니다.'
        : search.value.trim() ? '검색 조건에 맞는 대상자가 없습니다.' : '선택한 구역의 대상자가 없습니다.'));
    }
    search.addEventListener('input', () => {
      targetSearch = search.value;
      filterTargets();
    });
    if(!focusedTarget)ctx.viewState?.bind('daily.targets.filters',{search},{afterRestore(){targetSearch=search.value;}});
    filterTargets();
    const stageNotice = canWrite && !context.stages.length ? notice('info', '사용할 전도 단계가 등록되면 대상자를 등록하거나 단계를 변경할 수 있습니다.') : null;
    const rosterNotice = canWrite && !context.members.length ? notice('info', '선택한 일자의 구역 명부가 있어야 대상자의 인도자를 지정할 수 있습니다.') : null;
    const allTargets = focusedTarget ? action('전체 대상자 보기', () => {
      focusedTarget = '';
      targetSearch = '';
      renderView();
      content.querySelector('.daily-report-target-search input')?.focus();
    }, 'small') : null;
    return h('section', { class: 'panel' }, heading(focusedTarget ? '선택한 대상자' : '대상자', resultCount, allTargets || addTarget),
      stageNotice, rosterNotice,canWrite?h('p',{class:'muted daily-draft-help',text:targetDraftHelp()}):null, focusedTarget ? null
        : h('div', { class: 'daily-report-target-search' }, field('대상자 검색', search)),
      submitted.length && !focusedTarget ? h('p', { class: 'muted', text: '이미 상신한 대상자의 단계를 변경하려면 이름 전체를 검색하세요.' }) : null,
      destination);
  }

  function renderPeriod(period, label, id) {
    const kinds = [
      ['활동자', period.activeCount],
      ...activityOptions().map(([code, name]) => [name, period.statusCounts?.[code]]),
    ];
    const changes = period.changes || [];
    const large = changes.length > 6;
    const changeList = h('ul', { class: 'daily-change-list' }, changes.map((row) => {
      const detail = row.action === 'DROP' ? row.dropReason : [row.fromStage, row.toStage].filter(Boolean).join(' → ');
      return h('li', {}, h('strong', { text: row.name }),
        h('span', { class: 'badge', text: TARGET_ACTION[changeKind(row)] || row.action }),
        h('span', { class: 'muted daily-change-date', text: row.date }),
        detail ? h('p', { class: 'daily-change-detail', text: detail }) : null);
    }));
    const changeContent = large ? h('details', { class: 'daily-report-changes' },
      h('summary', { text: `대상자 변경 기록 ${count(changes.length)}건` }),
      h('div', { class: 'daily-change-scroll', role: 'region', 'aria-label': `${label} 대상자 변경 기록`, tabindex: 0 }, changeList))
      : changes.length ? changeList : h('p', { class: 'daily-empty', text: '대상자 변경 기록이 없습니다.' });
    return h('section', { id, class: 'panel daily-report-section' }, heading(label, h('p', { class: 'daily-report-period', text: dateRange(period) })),
      h('dl', { class: 'daily-report-counts' }, kinds.map(([name, value]) => h('div', {}, h('dt', { text: name }), h('dd', { text: count(value) })))),
      changeContent);
  }

  function renderComparison(week, previous, comparison) {
    const compare = (name, current, before) => ({
      name, current, before, delta: current == null || before == null ? null : current - before,
    });
    const activity = compare('활동자', week.activeCount, previous.activeCount);
    activity.delta = comparison?.activeDifference ?? activity.delta;
    const rows = [activity, ...activityOptions().map(([code, name]) =>
      compare(name, week.statusCounts?.[code], previous.statusCounts?.[code])),
    ...Object.entries(TARGET_ACTION).map(([code, name]) => compare(name,
      week.changes?.filter(row => changeKind(row) === code).length, previous.changes?.filter(row => changeKind(row) === code).length))];
    return h('section', { id: 'daily-report-comparison', class: 'panel daily-report-section daily-report-comparison' }, heading('전주 비교'),
      h('p', { class: 'daily-comparison-period daily-report-period' },
        h('span', { text: `이번 주 ${dateRange(week)}` }), h('span', { text: `지난주 ${dateRange(previous)}` })), table([
      { key: 'name', label: '항목' },
      { label: '이번 주', render: ({ current }) => count(current) },
      { label: '지난주', render: ({ before }) => count(before) },
      { label: '증감', render: ({ delta }) => difference(delta) },
    ], rows), h('p', { text: '지난주 활동 → 이번 주 비활동 ' + count((comparison?.activeToInactive || []).length) + '명'
      + (comparison?.activeToInactive?.length ? ' · ' + comparison.activeToInactive.join(', ') : '') }));
  }

  function renderExport() {
    const reportDate = input('reportDate', scope.date, { type: 'date', required: true });
    const areas=[['','전체 지역 · 전체 구역'],...[...new Map((context?.districts||[]).map(d=>[d.regionCode,d])).values()]
      .map(d=>[JSON.stringify([d.regionCode,'']),d.regionName+' · 전체 구역']),
      ...(context?.districts||[]).map(d=>[JSON.stringify([d.regionCode,d.districtCode]),d.regionName+' / '+d.name])];
    const area=select(areas,scope.regionCode?JSON.stringify([scope.regionCode,'']):'');
    const workbook = h('input', { type: 'file', name: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const password = h('input', { type: 'password', name: 'password', autocomplete: 'off', disabled: true });
    const passwordField = field('파일 열기 암호 (선택)', password, '암호로 보호된 엑셀이면 입력하세요.');
    passwordField.classList.add('daily-report-template');
    passwordField.hidden = true;
    workbook.addEventListener('change', () => {
      password.value = '';
      passwordField.hidden = password.disabled = !workbook.files.length;
      const filename = workbook.files[0]?.name;
      fileHelp.textContent = filename ? `선택한 파일: ${filename}` : '선택하지 않으면 새 누적 엑셀로 저장합니다.';
      workbook.title = filename || '';
    });
    const exportStatus = h('div', { role: 'status' });
    const fileField = field('기존 누적 엑셀 (선택)', workbook, '선택하지 않으면 새 누적 엑셀로 저장합니다.');
    fileField.classList.add('daily-report-template', 'daily-report-file');
    const fileHelp = fileField.querySelector('small');
    fileHelp.setAttribute('role', 'status');
      const button = h('button', { type: 'submit', class: 'btn primary' }, icon('download'), '엑셀 다운로드');
    const form = h('form', { class: 'daily-report-export', onsubmit: async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      clear(exportStatus);
      let selected;
      try { selected = cumulativeExportScope(reportDate.value, area.value); }
      catch (error) {
        exportStatus.append(notice('error', errorMessage(error)));
        return;
      }
      const params = scopeQuery(selected);
      button.disabled = true;
      reportDate.disabled = area.disabled = workbook.disabled = password.disabled = true;
      try {
        const filename = `SMOA-전도일보-${selected.from}.xlsx`;
        const file = workbook.files[0];
        if (file) {
          const body = new FormData();
          body.append('file', file);
          if (password.value) body.append('password', password.value);
          await ctx.api.download(API + '/export/cumulative?' + params, filename, body);
          password.value = '';
        } else await ctx.api.download(API + '/export/cumulative?' + params, filename);
      } catch (error) {
        exportStatus.append(notice('error', errorMessage(error)));
      } finally {
        button.disabled = false;
        reportDate.disabled = area.disabled = workbook.disabled = false;
        password.disabled = !workbook.files.length;
      }
    } }, field('반영 범위',area),field('반영할 일보 일자', reportDate), fileField, passwordField, button);
    ctx.viewState?.bind('daily.export.single-day.filters',{area});
    return h('section', { id: 'daily-export', class: 'panel daily-report-section' }, heading('누적 엑셀'),
      h('p', { class: 'muted', text: '선택한 하루의 최종 확정 일보만 누적 엑셀에 반영합니다. 지역 또는 구역을 선택해 범위를 좁힐 수 있습니다.' }), form, exportStatus);
  }

  async function showReport(id) {
    const report = h('div', {}, notice('info', isAdmin?'일보와 주간 보고를 조회하는 중입니다.':'일일 보고를 조회하는 중입니다.'));
    const choices = [['daily-period-day', '일일 보고'], ...(isAdmin?[['daily-period-week', '주간 보고'], ['daily-report-comparison', '전주 비교']]:[])];
    if (canRegionalText) choices.unshift(['daily-regional-text', '지역 보고 텍스트']);
    if (canExport) choices.push(['daily-export', '누적 엑셀']);
    const buttons = choices.map(([sectionId, label]) => {
      const button = action(label, () => {
        const section = content.querySelector(`#${sectionId}`);
        section?.scrollIntoView({ block: 'start' });
        section?.querySelector('h3').focus({ preventScroll: true });
      }, 'ghost');
      button.disabled = !['daily-export', 'daily-regional-text'].includes(sectionId);
      return button;
    });
    content.append(h('nav', { class: 'daily-report-jumps', 'aria-label': '보고서 이동' }, buttons));
    if (canRegionalText) content.append(regionalReportText(ctx, { ...scope, districts: context?.districts }));
    content.append(report);
    if (canExport) content.append(renderExport());
    try {
      const summary = await ctx.api.get(API + '/data/summary?' + scopeQuery(scope));
      if (reportRequest !== id) return;
      clear(report).append(renderPeriod(summary.day, '일일 보고', 'daily-period-day'));
      if(isAdmin) report.append(renderPeriod(summary.week, '주간 보고', 'daily-period-week'),renderComparison(summary.week, summary.previousWeek, summary.weeklyComparison));
      buttons.forEach((button) => { button.disabled = false; });
    } catch (error) {
      if (reportRequest !== id) return;
      clear(report).append(notice('error', errorMessage(error)),
        action('다시 조회', () => preserveScrollPosition(ctx.container, renderView)));
    }
  }

  async function changeConfirmation(endpoint,body,message) {
    if(saving||loading) return;
    const changingFinal=endpoint==='finalize'||endpoint==='unfinalize';
    if(activityDraft.size&&!changingFinal) {ctx.toast('구성원 활동을 먼저 저장해 주세요.','error');return;}
    if(activityDraft.size&&changingFinal) message+=' 화면에서 저장하지 않은 구성원 활동은 반영되지 않습니다.';
    if(!confirmAction(message)) return;
    saving=true;setLoading(true);
    try {
      const result=await ctx.api.post(API+'/data/'+endpoint,body);
      await load(scope);
      if(endpoint==='confirm'&&isAdmin&&result.pendingChanges?.length)
        status.replaceChildren(notice('info','삭제 검토 중인 대상자의 임시 변경은 검토가 끝난 뒤 반영할 수 있습니다. 다른 수정 내용은 반영되었습니다.'));
    }
    catch(error) {status.replaceChildren(notice('error',errorMessage(error)));}
    finally {saving=false;setLoading(false);}
  }

  function targetDraftHelp() {
    return isAdmin&&context?.confirmed
      ? '임시 저장한 대상자 변경은 ‘수정 반영’을 누르면 대상자 정보와 확정 일보에 반영됩니다.'
      : '임시 저장한 대상자 변경은 구역 일보 확정 시 대상자 관리에 반영됩니다.';
  }

  function renderConfirmationControls() {
    const region=confirmations.regions.find(r=>r.regionCode===scope.regionCode);
    const scopeWritable=writeGranted && (context?.writable ?? true);
    let selected;
    if(scope.districtCode&&context) {
      selected=h('section',{class:'panel daily-district-confirmation'},h('strong',{text:scope.date+' · '+(context.districts.find(d=>d.regionCode===scope.regionCode&&d.districtCode===scope.districtCode)?.name||'선택 구역')}));
      const cutoff = historicalCutoff(context);
      if (cutoff) {
        selected.append(h('p', { class: 'muted', text: `최신 확정일 ${cutoff}보다 이전인 전도일보는 조회만 할 수 있습니다.` }));
      } else if(context.confirmed) {
        selected.append(h('p',{class:'muted',text:isAdmin
          ? (region?.finalized?'최종 확정된 일보입니다. 관리자는 확정 상태를 유지한 채 수정할 수 있습니다.':'구역 일보가 확정되었습니다. 관리자는 확정을 취소하지 않고 수정할 수 있습니다.')+' '+targetDraftHelp()
          : region?.finalized?'관리자가 최종 확정한 일보입니다. 조회만 가능하며 수정은 관리자만 할 수 있습니다.':'구역 일보가 확정되어 수정할 수 없습니다. 수정하려면 구역 확정을 먼저 취소해 주세요.'}));
        if(scopeWritable&&isAdmin&&context.pendingChanges?.length) selected.append(action('수정 반영',()=>changeConfirmation('confirm',scope,'관리자 수정 내용을 대상자 정보와 확정 일보에 반영하시겠습니까? 확정 상태는 유지됩니다.'),'primary'));
        if(scopeWritable&&!region?.finalized) selected.append(action('구역 확정 취소',()=>changeConfirmation('unconfirm',scope,'구역 일보 확정을 취소하고 다시 수정하시겠습니까? 이미 대상자 관리에 반영된 원본은 자동으로 되돌리지 않습니다.'),'small'));
      } else {
        selected.append(h('p',{class:'muted',text:targetDraftHelp()+' 확정 취소는 이미 반영된 원본을 자동 복원하지 않습니다.'}));
        if(scopeWritable) selected.append(action('구역 일보 확정',()=>changeConfirmation('confirm',scope,scope.date+' 구역 일보를 확정하시겠습니까? 확정 후에는 확정을 취소해야 수정할 수 있습니다.'),'primary'));
      }
    }
    if(isAdmin) for(const region of confirmations.regions) {
      const done=region.districts.filter(d=>d.confirmed).length;
      const cutoff = historicalCutoff(region);
      const finalButton = cutoff ? null : action(region.finalized?'최종 확정 취소':'최종 일보 확정',()=>changeConfirmation(region.finalized?'unfinalize':'finalize',
        {date:scope.date,regionCode:region.regionCode},region.finalized?'최종 확정을 취소하시겠습니까? 구역별 확정은 유지됩니다.':scope.date+' '+region.name+' 일보를 최종 확정하시겠습니까? 미확정 구역도 저장된 자료와 반영 가능한 대상자 임시 변경으로 확정합니다. 이후에는 관리자만 수정할 수 있습니다.'),region.finalized?'small':'primary small');
      if (finalButton) finalButton.disabled=!writeGranted || region.writable===false;
      confirmation.append(h('section',{class:'panel daily-finalization'},
        h('header',{},h('div',{},h('strong',{text:region.name+' 확정 현황'}),h('p',{class:'muted',text:done+' / '+region.districts.length+'개 구역 확정'})),finalButton),
        h('div',{class:'daily-confirmation-districts'},region.districts.map(d=>action(d.name+' · '+(d.confirmed?'확정':'미확정'),()=>{
          if(saving||loading) return;
          focusedTarget='';
          void load({date:scope.date,regionCode:d.regionCode,districtCode:d.districtCode});
        },d.confirmed?'small daily-district-confirmed':'small ghost'))),
        region.finalized ? badge('최종 확정','ok') : null,
        cutoff ? h('p', { class: 'muted daily-finalization-help', text: `${cutoff}보다 이전인 지역 일보는 최종 확정하거나 취소할 수 없습니다.` })
          : !region.finalized ? h('p',{class:'muted daily-finalization-help',text:'관리자는 구역별 확정 여부와 관계없이 저장된 자료를 최종 확정할 수 있습니다.'}) : null));
    }
    if(selected) confirmation.append(selected);
  }

  function renderView() {
    const id = ++reportRequest;
    tabButtons.forEach((button, index) => {
      const active = views[index][0] === view;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      if (index === 0) button.textContent = activityDraft.size ? `구성원 활동 (${count(activityDraft.size)})` : VIEWS[0][1];
      if (views[index][0] === 'deletions') {
        const pending=(deletionRows||[]).filter(r=>r.status==='PENDING').length;
        button.textContent=pending?`삭제 내역 (검토 대기 ${count(pending)})`:'삭제 내역';
      }
      if (active) content.setAttribute('aria-labelledby', button.id);
    });
    styleStatusTabs(tabs);
    clear(content);
    clear(confirmation);
    renderConfirmationControls();
    if(view==='deletions') return showDeletions(loadVersion);
    if (view === 'targets' && context) {
      const pending = focusedTarget ? null : renderHoldPanel();
      if (pending) content.append(pending);
      if (scope.districtCode) {
        content.append(renderTargets());
        return;
      }
    }
    if (!scope.districtCode) {
      if(view==='report'&&(canExport||canRegionalText)) {
        if (canRegionalText) content.append(regionalReportText(ctx, { ...scope, districts: context?.districts }));
        if (canExport) content.append(renderExport());
        return;
      }
      content.append(notice('info', context?.districts.length ? '구역과 일자를 선택한 뒤 조회하세요.' : '조회할 수 있는 구역이 없습니다.'));
    } else if (view === 'activities') content.append(renderActivities());
    else return showReport(id);
  }

  async function showDeletions(version){
    const result=h('div',{},notice('info','삭제 내역을 조회하는 중입니다.'));
    content.append(result);
    try{
      if(!deletionRows){
        const rows=await (deletionRequest ||= ctx.api.get(API+'/data/deletion-requests?status=ALL'));
        if(version!==loadVersion||!ctx.container.isConnected)return;
        deletionRows=rows;
      }
      if(!result.isConnected)return;
      result.replaceChildren(deletionList(ctx,deletionRows,()=>load(scope,{keepDraft:true})));
      const pending=deletionRows.filter(r=>r.status==='PENDING').length;
      const button=tabButtons[views.findIndex(([key])=>key==='deletions')];
      if(button)button.textContent=pending?`삭제 내역 (검토 대기 ${count(pending)})`:'삭제 내역';
    }catch(error){
      if(version!==loadVersion)return;
      deletionRequest=null;
      if(!result.isConnected)return;
      result.replaceChildren(notice('error',errorMessage(error)),action('다시 조회',()=>
        preserveScrollPosition(ctx.container,()=>{clear(content);return showDeletions(version);})));
    }
  }

  await load(scope, { chooseSingleDistrict: !scope.districtCode });
}
