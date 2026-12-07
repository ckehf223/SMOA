import { HEADERS, preview } from '/assets/daily/activity-notices.js';
import { clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { action } from './business-ui.js';
import { review } from './daily-workbook-ui.js';

const base = '/api/programs/daily';
const today = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
const districtKey = value => String(value ?? '').normalize('NFC').replace(/\s/g, '').replace(/^(\d+)구역$/, '$1');
const safeText = value => String(value ?? '').replace(/(?<!\d)(?:\+82[- ]?10|01[016789])[- ]?\d{3,4}[- ]?\d{4}(?!\d)/gu,
  phone => '끝 네 자리 ' + phone.replace(/\D/g, '').slice(-4));
const message = err => notice('error', safeText(errorMessage(err)));

function rowDistrict(row, members, districts) {
  const member = members.get(row._key);
  if (member) return member.districtName;
  // Unmatched notice rows use the native [name, reported district] identity.
  let reported;
  try { [, reported] = JSON.parse(row._key); } catch {}
  return districts.find(d => districtKey(d.districtName) === districtKey(reported))?.districtName || '';
}

async function convert(text, date, kind, roster, districts) {
  const members = new Map(roster.map(m => [String(m.id), m]));
  const workspace = { members: [...members].map(([code, m]) => ({ code, name: m.name, unitId: m.districtName })) };
  const result = preview(workspace, text, { date, activityKind: kind });
  const permitted = new Set(districts.map(d => districtKey(d.districtName)));
  for (const match of text.matchAll(/^\s*(\d+구역)\s*[/／]\s*(.+)$/gmu)) {
    if (districtKey(match[1]) !== '0' && !/^이름(?:[/／]|$)/u.test(match[2]) && !permitted.has(districtKey(match[1]))) {
      result.errors.push(match[1] + '은 선택한 지역의 조회 가능한 구역에 없습니다.');
    }
  }
  const keys = new Map();
  // The browser adapter leaves the native hash input intact. Digest once per distinct session.
  for (const row of result.activityRows) if (row.회차ID) keys.set(row.회차ID, '');
  await Promise.all([...keys.keys()].map(async raw => {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw.slice(3))));
    keys.set(raw, 'AP-' + [...bytes.slice(0, 16)].map(n => n.toString(16).padStart(2, '0')).join(''));
  }));
  const rows = result.activityRows.map((row, index) => {
    const district = rowDistrict(row, members, districts);
    if (!district || !permitted.has(districtKey(district))) result.errors.push((index + 2) + '행 활동자의 구역을 확인하세요.');
    const values = Object.fromEntries(HEADERS.map(label => [label, row[label] || '']));
    values.회차ID = keys.get(row.회차ID) || '';
    return { sheet: '활동기록', line: index + 2, district, region: districts[0].regionName, values };
  });
  return { ...result, errors: [...new Set(result.errors)], data: { date, rows } };
}

function analysis(result) {
  const records = result.activityRows;
  const clock = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  let total = 0, known = 0;
  for (const row of records) {
    const complete = Boolean(row.시작시간 && row.종료시간);
    if (complete) { total += (clock(row.종료시간) - clock(row.시작시간) + 1440) % 1440; known++; }
  }
  return h('section', { 'aria-label': '활동 기록 양식 미리보기' },
    h('h3', { text: '활동 기록 양식 미리보기' }),
    table([{ key: '_타임', label: '타임' }, ...HEADERS.filter(label=>label!=='회차ID')
      .map(label => ({ label, render: row => safeText(row[label]) }))], records),
    h('p', { class: 'muted', text: `같은 사람도 타임별로 별도 행을 저장합니다. 시작·종료가 모두 있는 ${known}개 구간의 활동시간 합계는 ${total.toLocaleString('ko-KR')}분입니다.` }));
}

export function mountActivityWorkbooks(ctx, container, districts) {
  const areas = [...new Map(districts.map(d => [d.regionCode, d.regionName])).entries()];
  if (!areas.length) return;
  const canSave = ctx.permissions.write && ctx.me?.permissions?.activities?.write;
  if (!document.querySelector('link[href="/assets/css/daily-activity-workbook.css"]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/daily-activity-workbook.css' }));
  container.classList.add('daily-activity-work');
  const region = select(areas, areas[0][0]);
  const date = h('input', { type: 'date', value: today(), required: true });
  const kind = select(['적극적 활동','소극적 활동','대화','콜링','만남',['custom','직접 입력']],'적극적 활동');
  const customKind = h('input', { type:'text', maxlength:60 });
  const kindField = field('활동 종류 직접 입력', customKind);
  kindField.hidden=true;
  kind.addEventListener('change',()=>{kindField.hidden=kind.value!=='custom';if(!kindField.hidden)customKind.focus();});
  const raw = h('textarea', { rows: 10, maxlength: 1000000, required: true, spellcheck: 'false',
    placeholder: '1타임 활동 (12:30-16:00)/예시장소\n- 주관자: 예시활동자\n1구역/예시활동자(13:40-)' });
  const resultHost = h('div'), reviewHost = h('div'), status = h('div', { 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '변환 확인' });
  const save = action('자료 반영 미리보기', () => run('preview'));
  const download = action('활동 기록 엑셀 저장', () => run('download'));
  const importForm = canSave ? fileImport(ctx, areas, districts) : null;
  const form = h('form', { class: 'daily-work-body', 'aria-label': '활동 기록 변환',
    onsubmit: event => { event.preventDefault(); void run('convert'); } },
    h('div', { class: 'daily-work-fields' }, field('보고일 *', date), field('활동 종류', kind), kindField,
      areas.length>1?field('지역',region):null),
    field('활동 공지 원문', raw), h('div', { class: 'actions' }, submit, ctx.permissions.export ? download : null,
      importForm ? action('엑셀 가져오기', importForm.open) : null, canSave ? save : null), status, resultHost, reviewHost);
  let revision = 0, checked = null;
  function invalidate() {
    revision++;
    checked = null;
    submit.disabled = false; save.disabled = true; download.disabled = true;
    clear(resultHost); clear(reviewHost); clear(status);
  }
  for (const name of ['input', 'change']) form.addEventListener(name, invalidate);
  invalidate();
  container.append(h('section', { class: 'panel daily-work-panel' },
    h('header', {class:'daily-work-head'}, h('h2', { text: '활동 기록 변환' }),
      h('p', { class:'muted', text:'타임 제목과 구역/이름이 들어 있는 활동 공지를 붙여넣으세요.' })), form),
    mountDailyAnalysis(ctx, districts));
  async function run(mode) {
    const serial = ++revision;
    clear(status); clear(reviewHost);
    submit.disabled = true; save.disabled = true; download.disabled = true;
    try {
      if (mode === 'convert') {
        checked = null;
        clear(resultHost);
        const day = date.value, regionCode = region.value, source = raw.value,
          activityKind = kind.value==='custom'?customKind.value.trim():kind.value;
        if (!activityKind) throw Error('활동 종류를 입력하세요.');
        const roster = await ctx.api.get(base + '/workbook/roster?' + new URLSearchParams({ date: day, region: regionCode }));
        if (serial !== revision) return;
        const output = await convert(source, day, activityKind, roster, districts.filter(d => d.regionCode === regionCode));
        if (serial !== revision) return;
        if (output.activityRows.length) resultHost.append(analysis(output));
        for (const [messages, tone] of [[output.errors, 'error'], [output.warnings, 'warn']]) {
          if (messages.length) status.append(notice(tone, messages.slice(0, 20).map(safeText).join(' · ') +
            (messages.length > 20 ? ` 외 ${messages.length - 20}건` : '')));
        }
        if (!output.errors.length) checked = { region: regionCode, time: true, data: output.data };
      } else if (checked && mode === 'download') {
        await ctx.api.download(base + '/export/clean.xlsx', '활동기록-' + checked.data.date + '.xlsx', checked);
      } else if (checked && mode === 'preview') {
        const response = await ctx.api.post(base + '/workbook/preview-text', checked);
        if (serial === revision) review(ctx, reviewHost, response);
      }
    } catch (error) {
      if (serial === revision) status.append(message(error));
    } finally {
      if (serial === revision) {
        submit.disabled = false;
        save.disabled = !checked; download.disabled = !checked;
      }
    }
  }
  if (importForm) {
    container.append(importForm.dialog);
    if (ctx.initialQuery?.get('import')==='activity') importForm.open();
  }
}

function fileImport(ctx, areas, districts) {
  const file = h('input', { type: 'file', accept: '.xlsx', required: true });
  const date = h('input', { type: 'date', value: today(), required: true });
  const region = select(areas, areas[0][0]), district = select([]);
  const status = h('div', { 'aria-live': 'polite' }), staged = h('div');
  const submit = h('button', { type: 'submit', class: 'btn', text: '활동 엑셀 미리보기' });
  function districtsForRegion() {
    district.replaceChildren(...select([['', '활동자 명부에서 확인'], ...districts.filter(d => d.regionCode === region.value)
      .map(d => [d.districtName, d.districtName])]).children);
    district.value = '';
  }
  districtsForRegion();
  region.addEventListener('change', districtsForRegion);
  file.addEventListener('change', () => {
    const day = file.files[0]?.name.match(/\d{4}-\d{2}-\d{2}/)?.[0];
    if (day) date.value = day;
  });
  let revision = 0;
  const form = h('form', { 'aria-label': '활동 기록 엑셀 가져오기', onsubmit: async event => {
    event.preventDefault();
    const serial = ++revision;
    clear(staged); clear(status);
    const selected = file.files[0];
    if (!selected || selected.size > 15 * 1024 * 1024) { status.append(notice('error', '15MB 이하의 활동 기록 엑셀을 선택하세요.')); return; }
    const body = new FormData();
    body.append('file', selected); body.append('date', date.value); body.append('region', region.value);
    body.append('district', district.value); body.append('sheets', '활동기록');
    submit.disabled = true;
    try {
      const response = await ctx.api.post(base + '/workbook/preview', body);
      if (serial === revision) review(ctx, staged, response);
    } catch (error) { if (serial === revision) status.append(message(error)); }
    finally { if (serial === revision) submit.disabled = false; }
  } }, h('div', { class: 'filters' }, field('활동 기록 엑셀', file), field('보고일', date), field('지역', region), field('기본 구역', district)), submit);
  for (const name of ['input', 'change']) form.addEventListener(name, () => {
    revision++; submit.disabled = false; clear(staged); clear(status);
  });
  const dialog=h('dialog',{class:'daily-activity-import-dialog','aria-labelledby':'daily-activity-import-heading'},
    h('header',{class:'daily-work-head'},h('h2',{id:'daily-activity-import-heading',text:'활동 기록 엑셀 가져오기'}),
      action('닫기',()=>dialog.close(),'small')),
    h('div',{class:'daily-work-body'},form,status,staged));
  return {dialog,open:()=>{ if(!dialog.open){dialog.showModal();file.focus();} }};
}

function mountDailyAnalysis(ctx,districts) {
  const dimensions=['개인별','지역별','구역별','반별','시간대별','일자별'];
  const from=h('input',{type:'date'}),to=h('input',{type:'date'});
  const districtsList=districts.map(d=>[JSON.stringify([d.regionCode,d.districtCode]),d.regionName+' / '+d.districtName]);
  const district=select([['','전체'],...districtsList],'');
  const basis=select(dimensions,dimensions[0],{'aria-label':'집계 기준'});
  const output=h('div',{'aria-live':'polite'},h('p',{class:'muted',text:'기간과 구역을 정하고 분석 조회를 누르세요.'}));
  const submit=h('button',{type:'submit',class:'btn primary',text:'분석 조회'});
  const dimensionTable=h('div');
  let filters=null,last=null,serial=0;
  const columns=[
    ['label','구분'],['workers','활동자 수'],['days','활동일수'],['activities','기록 수'],['minutes','활동시간(분)'],
    ['findings','최초 창출'],['missingTime','시간 미기록'],
  ].map(([key,label])=>key==='minutes'?{key,label,render:row=>row.minutes??'미기록'}:{key,label});
  function requestParams() {
    const query=new URLSearchParams();
    if(from.value)query.set('from',from.value);
    if(to.value)query.set('to',to.value);
    if(district.value) {
      const [regionCode,districtCode]=JSON.parse(district.value);
      query.set('regionCode',regionCode);
      query.set('districtCode',districtCode);
    }
    return query;
  }
  function showDimension() {
    clear(dimensionTable).append(table(columns,last.groups[basis.value]));
  }
  basis.addEventListener('change',showDimension);
  const status=h('div',{'aria-live':'polite'});
  async function exportAnalysis(dimension) {
    try{
      clear(status);
      const query=new URLSearchParams(filters);
      if(dimension)query.set('dimension',dimension);
      await ctx.api.download(base+'/export/analysis.xlsx?'+query,'SMOA-활동전도분석.xlsx');
    }catch(error){status.append(message(error));}
  }
  const form=h('form',{class:'daily-work-analysis-filters',onsubmit:async event=>{
    event.preventDefault();
    const revision=++serial,query=requestParams();
    submit.disabled=true;
    try{
      const data=await ctx.api.get(base+'/analysis?'+query);
      if(revision!==serial)return;
      last=data;filters=query;showDimension();
      const rankings=['개인별','시간대별','구역별','반별'].map((key,index)=>
        h('section',{},h('h3',{text:['인도자별 창출','찾은 시간대별 창출','구역별 창출','인도자 반별 창출'][index]}),
          table([{key:'label',label:'구분'},{key:'findings',label:'최초 창출(건)'}],(key==='개인별'?data.workerTotals:key==='반별'?data.classFindings:data.groups[key])
            .filter(row=>row.findings>0).sort((a,b)=>b.findings-a.findings))));
      clear(output).append(
        h('section',{class:'panel daily-work-panel'},h('header',{class:'daily-work-head daily-work-flex'},
          h('h3',{text:'기준별 활동·전도 분석'}),basis),
          h('div',{class:'daily-work-body'},ctx.permissions.export?h('div',{class:'actions'},
            action('현재 집계 엑셀',()=>exportAnalysis(basis.value)),action('전체 기준·상세 엑셀',()=>exportAnalysis(null))):null,status,
            h('p',{class:'muted',text:'시간대별 활동자는 해당 시간에 활동 구간이 걸친 고유 인원입니다.'}),dimensionTable)),
        notice('info','최초 창출 '+data.findings+'건 · 활동 구간 '+data.activityCount+'건. 최초 창출은 찾은 날짜 기준으로 대상자당 한 번 집계합니다.'),
        h('h3',{text:'활동자별 활동'}),table(columns,data.workerTotals.filter(row=>row.activities>0)),
        h('div',{class:'daily-work-analysis-grid'},rankings),
        h('h3',{text:'활동 구간'}),table([
          {key:'day',label:'활동일'},{key:'district',label:'구역'},{key:'worker',label:'활동자'},
          {label:'시작',render:r=>r.start?.slice(0,5)||'미기록'},
          {label:'종료',render:r=>r.end?.slice(0,5)||'미기록'},
          {label:'순활동(분)',render:r=>r.minutes??'미기록'},
        ],data.segments),
        data.activityCount>data.segments.length?h('p',{class:'muted',text:'활동 구간 상세의 앞 500건을 표시합니다.'}):null);
    }catch(error){if(revision===serial)clear(output).append(message(error));}
    finally{if(revision===serial)submit.disabled=false;}
  }},field('시작일',from),field('종료일',to),field('구역',district),submit);
  form.addEventListener('input',()=>{
    serial++;submit.disabled=false;clear(output).append(h('p',{class:'muted',text:'분석 조회를 누르세요.'}));
  });
  if(ctx.initialQuery){
    for(const [key,control]of[['from',from],['to',to]])if(ctx.initialQuery.has(key))control.value=ctx.initialQuery.get(key);
    const r=ctx.initialQuery.get('regionCode'),d=ctx.initialQuery.get('districtCode'),pair=JSON.stringify([r,d]);
    if(r&&d&&districtsList.some(([key])=>key===pair))district.value=pair;
  }
  ctx.viewState?.bind('daily.analysis',{from,to,district,basis},{afterRestore(){from.max=to.value;to.min=from.value;}});
  return h('section',{class:'panel daily-work-panel'},h('header',{class:'daily-work-head'},h('h2',{text:'활동·찾기 창출 분석'})),
    h('div',{class:'daily-work-body'},form,output));
}
