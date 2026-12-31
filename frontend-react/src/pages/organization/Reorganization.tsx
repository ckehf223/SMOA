import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { Page } from '../../components/layout/Page';
import { Button, Field, Notice, Select, type Option } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import { DateInput } from '../../components/ui/DateInput';
import { shiftDay, todayInSeoul } from '../../lib/dates';
import { queryString } from '../../lib/query';
import './reorganization.css';

type Region = { regionCode: string; name: string };
type Area = { code: string; name: string; unmatched?: number | null };
type Assignment = { id: string; district: string; classCode: string; title: string };
type Member = Assignment & { name: string; targets?: number | null };
type Label = { code: string; name: string; retired: boolean };
type Entry = {
  day: string; region: string;
  renames: { district: string; before: string; after: string; retired: boolean }[];
  movements: { id: string; source: string; destination: string; oldClass: string; newClass: string; oldTitle: string; newTitle: string }[];
};
type Board = {
  region: string; day: string; revision: string; areas: Area[]; members: Member[];
  classes: Record<string,string>; titles: Record<string,string>; blockers: string[]; history: Entry[];
};
type Plan = Pick<Board,'region'|'day'|'revision'> & { areas: Label[]; members: Assignment[] };
type Checked = { entry: Entry; totals: {code: string; name: string; members: number; targets?: number | null}[]; warnings: string[] };
type Review = { ticket: string; checked: Checked };
const url = '/api/programs/organization/data/reorganization';
const count = (size: number, targets?: number | null) => size + '명' + (targets == null ? '' : ' · 대상자 ' + targets.toLocaleString() + '건');
const normalize = (value: string) => value.normalize('NFKC').replace(/\s/g,'').toLowerCase();
const options = (dict: Record<string,string>, current: string): Option[] =>
  [...(Object.hasOwn(dict,current) ? [] : [[current,current ? current + ' (기존 값)' : '미지정'] as const]), ...Object.entries(dict).map(([code,name]) => [code,name] as const)];

function initialPlan({region, day, revision, areas, members}: Board): Plan {
  return {region, day, revision, areas: areas.map(({code,name}) => ({code,name,retired:false})),
    members: members.map(({id,district,classCode,title}) => ({id,district,classCode,title}))};
}

function summarize(base: Board, plan: Plan) {
  const active = plan.areas.filter(a => !a.retired);
  const valid = new Set(active.map(a => a.code));
  const issues = [...base.blockers], names = new Set<string>();
  const rows = base.members.map((m,i) => {
    const next = plan.members[i], pending = !valid.has(next.district);
    return {m, next, pending, changed:pending || next.district !== m.district || next.classCode !== m.classCode || next.title !== m.title};
  });
  const pending = rows.filter(r => r.pending).length;
  if (!active.length) issues.push('유지할 구역을 하나 이상 선택해 주세요.');
  if (pending) issues.push('미배정 ' + pending + '명의 이동 구역을 정해 주세요.');
  const areas = base.areas.map((area,i) => {
    const next = plan.areas[i], key = normalize(next.name);
    const before = rows.filter(r => r.m.district === area.code), after = rows.filter(r => r.next.district === area.code);
    const total = (group: typeof rows) => area.unmatched == null ? null : group.reduce((n,r) => n + (r.m.targets ?? 0),area.unmatched);
    if (next.retired) {
      if (area.unmatched) issues.push(area.name + '에 인도자 연결을 확인할 대상자가 ' + area.unmatched + '건 있습니다.');
    } else {
      if (!key) issues.push(area.name + '의 새 이름을 입력해 주세요.');
      else if (names.has(key)) issues.push(next.name + ' 이름이 중복됩니다.');
      names.add(key);
      if (after.filter(r => (base.titles[r.next.title] ?? r.next.title).trim() === '구역장').length > 1)
        issues.push(next.name + '에 구역장이 두 명 이상입니다. 직책을 확인해 주세요.');
    }
    return {area, next, before:count(before.length,total(before)), after:next.retired ? (after.length ? '미배정 ' + after.length + '명' : '종료 예정') : count(after.length,total(after)),
      changed:next.retired || next.name.trim() !== area.name, destination:next.name.trim() === area.name ? area.name : (next.name.trim() || '이름 입력') + ' (기존 ' + area.name + ')'};
  });
  return {areas, rows, issues, pending, size:active.length, labels:areas.filter(a => a.changed).length, moves:rows.filter(r => r.changed).length};
}

function Changes({base, entry}: {base: Board; entry: Entry}) {
  // Reconstruct displayed names for this event even after a later renumbering.
  const labels = new Map(base.areas.map(a => [a.code,a.name]));
  for (const later of base.history) if (later.day >= entry.day)
    for (const area of later.renames) labels.set(area.district,area.before);
  const after = new Map(labels);
  return <div className="org-changes">
    {entry.renames.map(a => {
      after.set(a.district,a.after);
      return <div key={a.district}><b>구역</b><span>{a.before}</span><span>{a.retired ? '종료' : a.after}</span></div>;
    })}
    {entry.movements.map(m => <div key={m.id}><b>{base.members.find(p => p.id === m.id)?.name ?? '이전 구성원'}</b>
      <span>{labels.get(m.source)} · {base.classes[m.oldClass] || m.oldClass} · {base.titles[m.oldTitle] || m.oldTitle}</span>
      <span>{after.get(m.destination)} · {base.classes[m.newClass] || m.newClass} · {base.titles[m.newTitle] || m.newTitle}</span></div>)}
  </div>;
}

export function Reorganization({regions,initialRegion,onClose}: {regions: Region[]; initialRegion: string; onClose: (saved:boolean) => void}) {
  const today = todayInSeoul();
  const [region,setRegion] = useState(regions.some(r => r.regionCode === initialRegion) ? initialRegion : regions[0]?.regionCode || '');
  const [day,setDay] = useState(shiftDay(today,1)), [base,setBase] = useState<Board>(), [plan,setPlan] = useState<Plan>();
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [saved,setSaved] = useState(false);
  const [review,setReview] = useState<Review>(), [phrase,setPhrase] = useState('');
  const [source,setSource] = useState(''), [search,setSearch] = useState(''), [filter,setFilter] = useState('');
  const [selected,setSelected] = useState<string[]>([]), [destination,setDestination] = useState('');
  const summary = base && plan ? summarize(base,plan) : null;
  const dirty = !!(summary?.labels || summary?.moves);
  const discard = () => saved || !dirty || window.confirm('작성 중인 개편안이 사라집니다. 계속할까요?');
  const reset = (board: Board) => {
    setBase(board); setPlan(initialPlan(board)); setSelected([]); setSource(''); setSearch(''); setFilter(''); setDestination(''); setError('');
  };
  async function load() {
    if (!region || !day || busy || !discard()) return;
    setBusy(true); setError('');
    try { reset(await api.get<Board>(url + queryString({region,day}))); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  async function preview() {
    if (!plan || busy || day !== plan.day || region !== plan.region) return;
    setBusy(true); setError(''); setPhrase('');
    try { setReview(await api.post<Review>(url + '/preview',plan)); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  const expected = plan?.day + ' 개편';
  async function apply() {
    if (!review || !plan || phrase !== expected || busy || saved) return;
    setBusy(true); setError('');
    try {
      await api.write<Checked>('POST',url + '/apply',{plan,ticket:review.ticket,confirmation:phrase});
      setSaved(true);
    } catch (err) { setError(errorMessage(err) + ' 적용 여부를 개편 이력에서 확인한 뒤 다시 검증해 주세요.'); }
    finally { setBusy(false); setReview(undefined); setPhrase(''); }
  }
  const patchLabel = (code: string, patch: Partial<Label>) => {
    if (!plan) return;
    setPlan({...plan,areas:plan.areas.map(a => a.code === code ? {...a,...patch} : a)});
    setDestination(''); setError('');
  };
  const assign = (idsToMove: string[], patch: Partial<Assignment>) => {
    if (plan) setPlan({...plan,members:plan.members.map(m => idsToMove.includes(m.id) ? {...m,...patch} : m)});
    if (patch.district && filter === 'pending' && ids.every(id => idsToMove.includes(id))) {
      setFilter('changed'); setSelected([]);
    }
    setError('');
  };
  const destinations: Option[] = summary?.areas.filter(a => !a.next.retired).map(a => [a.area.code,a.destination] as const) ?? [];
  const rows = summary?.rows.filter(({m,changed,pending}) => (!source || source === m.district)
    && (!filter || (filter === 'pending' ? pending : changed)) && normalize(m.name).includes(normalize(search))) || [];
  const ids = rows.map(r => r.m.id), chosen = ids.filter(id => selected.includes(id));
  const mismatch = !!base && (base.day !== day || base.region !== region);
  const selectSource = (code: string, pending = false) => {
    setSelected([]); setSource(code); setFilter(pending ? 'pending' : ''); setSearch('');
    document.getElementById('org-placement')?.scrollIntoView({block:'start'});
  };
  const close = () => { if (!busy && discard()) onClose(saved); };
  const regionName = regions.find(r => r.regionCode === base?.region)?.name;
  return <Page bodyClass="org-plan" actions={<Button disabled={busy} onClick={close}>조직 명부로 돌아가기</Button>}>
    <div className="org-work">
      <section className="panel org-toolbar">
        <div><h2>조직개편 관리</h2><p>작성·검증 단계에서는 명부가 바뀌지 않습니다. 화면을 닫으면 작성 중인 개편안은 사라집니다.</p></div>
        {!saved && <div className="org-actions">
          <Field label="지역"><Select disabled={busy} value={region} options={regions.map(r => [r.regionCode,r.name] as const)} onValue={setRegion}/></Field>
          <Field label="개편일"><DateInput label="개편일" value={day} min={today} clearOnInvalid disabled={busy} required onChange={setDay}/></Field>
          <Button look="primary" disabled={busy || !region || !day || day < today} onClick={load}>{base ? '명부 다시 불러오기' : '명부 불러오기'}</Button>
        </div>}
      </section>
      {error && (!base || mismatch) && <Notice kind="error">{error}</Notice>}
      {saved && plan && <section className="panel"><Notice kind="ok">{regionName} · {plan.day} 기준 개편을 {plan.day > today ? '예약' : '적용'}했습니다. 조직관리에서 기준일을 바꿔 전후 명부를 확인하세요.</Notice><Button onClick={close}>명부 확인</Button></section>}
      {!base && <section className="panel org-start"><h3>개편 전날의 명부를 기준으로 시작합니다</h3>
        <p>지역과 개편일을 확인하고 명부를 불러오세요. 같은 지역에서 구역 이름 변경, 구역 종료, 구성원 이동을 함께 검토할 수 있습니다.</p></section>}
      {base && !saved && base.history.length > 0 && <details className="panel org-history"><summary>{regionName} 개편 이력 · {base.history.length}건</summary>
        {base.history.map(e => <details key={e.day}><summary>{e.day} {e.day > today ? '예약' : '적용'} · 구역 {e.renames.length}개 · 구성원 {e.movements.length}명</summary>
          <Changes base={base} entry={e}/></details>)}</details>}
      {mismatch && !saved && <Notice kind="warn">지역 또는 개편일을 변경했습니다. 명부를 다시 불러오세요.</Notice>}
      {base && plan && summary && !mismatch && !saved && <>
        <div className="panel org-check">
          <div><strong>{regionName} · {plan.day}</strong><span>구역 {base.areas.length} → {summary.size}개 · 구성원 {base.members.length}명 중 {summary.moves}명 변경</span></div>
          <div className="org-actions">
            {summary.pending > 0 && <Button onClick={() => selectSource('',true)}>미배정 {summary.pending}명 보기</Button>}
            <Button disabled={busy || !dirty} onClick={() => discard() && reset(base)}>초기화</Button>
            <Button look="primary" disabled={busy || !dirty || !!summary.issues.length} onClick={preview}>개편안 검증</Button>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {summary.issues.length > 0 && <div className="org-issues" role="status">{summary.issues.join(' ')}</div>}
        </div>
        <section className="panel org-card" inert={busy}>
          <h3>구역 비교</h3><p>기존 구역명을 누르면 해당 구성원을 볼 수 있습니다. 이름만 바꾸면 원래 구성원은 유지됩니다.</p>
          <p>구역 미지정 구성원은 제외합니다. {base.areas.some(a => a.unmatched != null) && '대상자는 탈락을 포함하며 보류·삭제 등 화면에서 숨긴 건은 제외합니다.'}</p>
          <div className="org-pair org-heading"><b>개편 전 · {shiftDay(plan.day,-1)}</b><b>개편 후 · {plan.day}</b></div>
          {summary.areas.map(({area,next,before,after,changed}) => <div key={area.code} className={'org-pair' + (changed ? ' is-edited' : '')}>
            <button type="button" className="org-origin" onClick={() => selectSource(area.code)}><strong>{area.name}</strong><span>{before}</span></button>
            <div className="org-next">
              <div><input aria-label={area.name + ' 개편 후 구역명'} maxLength={60} disabled={next.retired} value={next.name} onChange={e => patchLabel(area.code,{name:e.target.value})}/>
                <span className={next.retired ? 'org-warning' : ''}>{after}</span></div>
              <label><input type="checkbox" checked={next.retired} onChange={e => patchLabel(area.code,{retired:e.target.checked})} aria-label={area.name + ' 종료'}/>종료</label>
            </div>
          </div>)}
        </section>
        <section className="panel org-card" id="org-placement" inert={busy}>
          <h3>인원 재배치 · {rows.length}명</h3>
          <div className="org-actions">
            <Field label="개편 전 구역"><Select value={source} onValue={v => {setSource(v); setSelected([]);}} options={[['','전체 구역'],...base.areas.map(a => [a.code,a.name] as const)]}/></Field>
            <Field label="배치 상태"><Select value={filter} onValue={v => {setFilter(v); setSelected([]);}} options={[['','전체'],['pending','미배정'],['changed','변경 인원']]}/></Field>
            <Field label="이름 검색"><input type="search" value={search} onChange={e => {setSearch(e.target.value); setSelected([]);}}/></Field>
          </div>
          <div className="org-bulk">
            <label><input type="checkbox" checked={!!ids.length && ids.length === chosen.length} disabled={!ids.length} onChange={e => setSelected(e.target.checked ? ids : [])}/>조회 인원 전체 선택</label>
            <Select aria-label="일괄 이동 구역" value={destination} options={[['','이동할 구역 선택'],...destinations]} onValue={setDestination}/>
            <Button disabled={!chosen.length || !destination} onClick={() => {assign(chosen,{district:destination}); setSelected([]);}}>선택 {chosen.length}명 이동</Button>
          </div>
          <div className="org-pair org-heading"><b>기존 소속</b><b>개편 후 구역 · 반 · 직책</b></div>
          {!rows.length && <p>조건에 맞는 구성원이 없습니다.</p>}
          {rows.map(({m,next,pending,changed}) => <div key={m.id} className={'org-pair' + (changed ? ' is-edited' : '')}>
            <label className="org-person"><input type="checkbox" checked={selected.includes(m.id)} onChange={e => setSelected(e.target.checked ? [...selected,m.id] : selected.filter(id => id !== m.id))}/>
              <span><strong>{m.name}</strong>{m.targets != null && <small>대상자 {m.targets}건</small>}
                <span>{base.areas.find(a => a.code === m.district)?.name} · {base.classes[m.classCode] || m.classCode} · {base.titles[m.title] || m.title}</span></span></label>
            <div className="org-fields">
              <Select className={pending ? 'org-warning' : ''} aria-label={m.name + ' 이동 구역'} options={pending ? [['','미배정'],...destinations] : destinations} value={pending ? '' : next.district} onValue={district => assign([m.id],{district})}/>
              <Select aria-label={m.name + ' 반'} options={options(base.classes,m.classCode)} value={next.classCode} onValue={classCode => assign([m.id],{classCode})}/>
              <Select aria-label={m.name + ' 직책'} options={options(base.titles,m.title)} value={next.title} onValue={title => assign([m.id],{title})}/>
            </div>
          </div>)}
        </section>
      </>}
      {base && plan && review && <Dialog className="panel org-review" label="개편안 검증 결과" locked={busy} backdropClose={false} onClose={() => setReview(undefined)}>
        <h2>개편안 검증 결과</h2>
        <h3>{regionName} · {plan.day}부터 {review.checked.totals.length}개 구역</h3>
        <div className="org-totals">{review.checked.totals.map(a => <span key={a.code}><strong>{a.name}</strong> {count(a.members,a.targets)}</span>)}</div>
        <h3>구역 {review.checked.entry.renames.length}개 · 구성원 {review.checked.entry.movements.length}명 변경</h3>
        <Changes base={base} entry={review.checked.entry}/>
        {review.checked.warnings.map(w => <Notice key={w} kind="warn">{w}</Notice>)}
        <p>적용하면 소속 기간과 구역 이력이 즉시 저장됩니다. 적용 후에는 이 화면에서 취소할 수 없습니다.</p>
        <Field label={'실제 적용하려면 “' + expected + '” 입력'}><input autoComplete="off" disabled={busy} value={phrase} onChange={e => setPhrase(e.target.value)}/></Field>
        <div className="org-actions"><Button disabled={busy} onClick={() => setReview(undefined)}>돌아가서 수정</Button>
          <Button look="primary" disabled={busy || phrase !== expected} onClick={apply}>{day > today ? '개편 예약 확정' : '개편 적용 확정'}</Button></div>
      </Dialog>}
    </div>
  </Page>;
}
