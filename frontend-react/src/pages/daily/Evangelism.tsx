import '@legacy-css/daily-evangelism.css';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { api, ApiError, errorMessage } from '../../api/client';
import { Page } from '../../components/layout/Page';
import { Badge, Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { toast } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { normalizeDay, shiftDay, todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import { useQueryClient } from '@tanstack/react-query';
import type { District, Row } from '../../types/common';
import { AttendanceExclusions } from './AttendanceExclusions';
import { Deletions } from './Deletions';
import { Holds } from './Holds';
import { DailyReports } from './Reports';
import { Roster } from './Roster';
import { count, data as url, historicalCutoff, type Scope } from './shared';
import { Targets } from './Targets';

const views = [['activities', '구성원 활동', 'activity'], ['targets', '대상자', 'people'], ['report', '일보·주간 보고', 'file'], ['deletions', '삭제 내역', 'file']] as const;
const code = (value: string | null) => /^[\p{L}\p{N}_.:@-]{1,64}$/u.test(value ?? '') ? value! : '';

export default function Evangelism() {
  const { me, permission } = useProgram(), address = useTabSearch(), admin = !!me.admin, today = todayInSeoul(), [remembered, remember] = useViewState('dailyEvangelism', 'daily.scope', { date: '', district: '' }), [savedView, saveView] = useViewState<string>('dailyEvangelism', 'daily.view', 'activities');
  const [start] = useState(() => {
    const routed = { regionCode: code(address.get('regionCode')), districtCode: code(address.get('districtCode')) }, own = me.dataScope?.type === 'ORG' ? new Set(me.dataScope.districts?.map(districtKey)) : null, district = districtKey(routed) || (own && !own.has(remembered.district) ? '' : remembered.district);
    return { scope: { date: normalizeDay(address.get('date') ?? '') || normalizeDay(remembered.date) || today, ...splitDistrict(district) } as Scope, recover: !address.size && !!(remembered.date || district), target: districtKey(routed) && address.get('tab') === 'targets' && /^[1-9]\d{0,18}$/.test(address.get('targetId') ?? '') ? address.get('targetId')! : '' };
  });
  const [wanted, setWanted] = useState(start.scope), [recover, setRecover] = useState(start.recover), [form, setForm] = useState({ date: wanted.date, district: districtKey(wanted) }), [tab, setTab] = useState(address.get('tab') ?? savedView), [focused, setFocused] = useState(start.target);
  const client = useQueryClient();
  const query = useReport<Row>(url + '/context' + queryString({ ...wanted })), fresh = !!query.data && !query.stale && !query.fetching, [loaded, setLoaded] = useState<{ scope: Scope; context: Row } | null>(null), [typed, setTyped] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const progress = useReport<Row>(loaded ? url + '/confirmations' + queryString({ date: loaded.scope.date }) : null);
  useEffect(() => {
    if (!fresh) return;
    const context = query.data!, districts = context.districts as Row[];
    if (!wanted.districtCode && districts.length === 1 && !loaded) { move({ date: context.date, regionCode: districts[0].regionCode, districtCode: districts[0].districtCode }); return; }
    setRecover(false);
    const scope = { ...wanted, date: context.date || wanted.date };
    if (loaded && (loaded.scope.date !== scope.date || districtKey(loaded.scope) !== districtKey(scope))) setTyped({});
    if (scope.date !== wanted.date) setForm({ date: scope.date, district: districtKey(scope) });
    setLoaded({ scope, context });
  }, [query.data, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!query.error) return;
    if (wanted.districtCode && query.error instanceof ApiError && query.error.status === 403) {
      setRecover(false); setLoaded(null); setTyped({}); setFocused('');
      move({ date: wanted.date, regionCode: '', districtCode: '' });
      toast('해당 일자에 조회할 수 있는 구역을 다시 선택해 주세요.', 'info');
      return;
    }
    if (recover && query.error instanceof ApiError && [400, 403].includes(query.error.status)) { setRecover(false); move({ date: today, regionCode: '', districtCode: '' }); toast('저장한 조회 범위를 복원할 수 없어 오늘 기준으로 조회했습니다.', 'info'); } else if (loaded) setForm({ date: loaded.scope.date, district: districtKey(loaded.scope) });
  }, [query.error]); // eslint-disable-line react-hooks/exhaustive-deps

  const context = loaded?.context, scope = loaded?.scope ?? wanted, editable = permission.write && (context?.writable ?? true), canWrite = !!context && editable && (admin || !context.confirmed), cutoff = historicalCutoff(scope.date, context?.latestConfirmedDate), blocked = query.fetching || busy;
  // 기록이 없는 구성원은 비활동자로 저장할 초안을 미리 보여 준다. 저장 전에는 '미저장'으로 센다.
  const draft = useMemo(() => {
    const values: Record<string, string> = {};
    if (canWrite) for (const member of context!.members as Row[]) { const stored = member.status == null ? '' : String(member.status), value = typed[member.employeeId] ?? (stored || (context!.confirmed ? '' : '4')); if (value !== stored) values[member.employeeId] = value; }
    return values;
  }, [context, canWrite, typed]), unsaved = Object.keys(draft).length;
  function move(next: Scope) { setMessage(null); setForm({ date: next.date, district: districtKey(next) }); remember({ date: next.date, district: districtKey(next) }); setWanted(next); }
  function go(next: Scope) {
    if (blocked) return;
    const sameDistrict = districtKey(next) === districtKey(scope), same = sameDistrict && next.date === scope.date;
    if (!same) { if (unsaved && !confirm('저장하지 않은 구성원 활동이 있습니다. 저장하지 않고 조회 조건을 변경하시겠습니까?')) return setForm({ date: scope.date, district: districtKey(scope) }); setFocused(''); }
    if (next.date === wanted.date && sameDistrict && districtKey(next) === districtKey(wanted)) reload(); else move(next);
  }
  function reload() {
    setMessage(null);
    // 기본 명부뿐 아니라 현재 열린 보류함·보고서·삭제 내역까지 한 번씩 다시 읽는다.
    void client.refetchQueries({ type: 'active', predicate: ({ queryKey: [kind, path] }) =>
      kind === 'report' && typeof path === 'string' && path.startsWith(url + '/') });
  }
  const setDay = (date: string) => { setForm({ ...form, date }); if (normalizeDay(date)) go({ date, ...splitDistrict(form.district) }); };
  async function confirmWork(endpoint: string, body: Row, text: string) {
    const final = endpoint.endsWith('finalize');
    if (blocked) return;
    if (unsaved && !final) return toast('구성원 활동을 먼저 저장해 주세요.', 'error');
    if (!confirm(text + (unsaved ? ' 화면에서 저장하지 않은 구성원 활동은 반영되지 않습니다.' : ''))) return;
    setBusy(true); setMessage(null);
    try {
      const result = await api.write<Row>('POST', `${url}/${endpoint}`, body);
      reload();
      if (endpoint === 'confirm' && admin && result.pendingChanges?.length) setMessage({ kind: 'info', text: '삭제 검토 중인 대상자의 임시 변경은 검토가 끝난 뒤 반영할 수 있습니다. 다른 수정 내용은 반영되었습니다.' });
    } catch (failure) { setMessage({ kind: 'error', text: errorMessage(failure) }); }
    setBusy(false);
  }
  const districts: District[] = context?.districts ?? [], options = districts.map(row => [districtKey(row), [row.regionName, row.name].filter(Boolean).join(' / ')] as const), draftHelp = admin && context?.confirmed ? '임시 저장한 대상자 변경은 ‘수정 반영’을 누르면 대상자 정보와 확정 일보에 반영됩니다.' : '임시 저장한 대상자 변경은 구역 일보 확정 시 대상자 관리에 반영됩니다.';
  const shownViews = views.filter(([key]) => key !== 'deletions' || admin), view = shownViews.some(([key]) => key === tab) ? tab : 'activities', deletions = useReport<Row[]>(admin && view === 'deletions' ? url + '/deletion-requests?status=ALL' : null), pending = deletions.data?.filter(row => row.status === 'PENDING').length ?? 0;
  const tabText = (key: string, label: string) => key === 'activities' && unsaved ? `구성원 활동 (${count(unsaved)})` : key === 'report' && !admin ? '일일 보고' : key === 'deletions' && pending ? `삭제 내역 (검토 대기 ${count(pending)})` : label;
  const choose = (key: string) => { if (blocked) return; setTab(key); saveView(key); };
  const [managing, setManaging] = useState(false);
  const manage = admin && permission.write && <Button look="small" disabled={blocked} aria-haspopup="dialog" onClick={() => setManaging(true)}>출결 제외 관리</Button>;
  function attendanceSaved(excluded: string[]) {
    setTyped(values => Object.fromEntries(Object.entries(values).filter(([id]) => !excluded.includes(id))));
    setManaging(false);
  }
  return <Page bodyClass="daily-evangelism">{view === 'report' && manage && managing && <AttendanceExclusions {...{ scope, districts }} onClose={() => setManaging(false)} onSaved={attendanceSaved} />}<form className="panel daily-report-scope" aria-label="일보 조회 조건" onSubmit={(event: FormEvent) => { event.preventDefault(); go({ date: form.date, ...splitDistrict(form.district) }); }}><Field label="일보 일자"><DateInput label="일보 일자" value={form.date} required disabled={blocked} onChange={setDay} /></Field>
      <Field label="구역" className="daily-district-field"><Select required value={form.district} disabled={blocked} options={[['', '구역을 선택하세요'], ...options]} onValue={district => setForm({ ...form, district })} /></Field><div className="daily-report-filter-actions"><Button look="ghost" disabled={blocked} onClick={() => setDay(shiftDay(today, -1))}>어제</Button><Button look="ghost" disabled={blocked} onClick={() => setDay(today)}>오늘</Button><Button look="primary" type="submit" icon="search" disabled={blocked}>조회</Button></div></form>
    <div role="status">{query.error && !query.fetching ? <LoadError error={query.error} retry={reload} previous={!!loaded} /> : progress.error && !progress.fetching ? <LoadError error={progress.error} retry={progress.reload} previous={!!progress.data} /> : query.fetching ? <Notice>전도 일보를 조회하는 중입니다.</Notice> : message && <Notice kind={message.kind}>{message.text}</Notice>}</div>
    {context && !progress.stale && progress.data && <div className="daily-confirm-controls" inert={blocked || progress.fetching}><Confirmation {...{ scope, context, admin, editable, cutoff, draftHelp }} write={permission.write} regions={progress.data.regions ?? []} run={confirmWork} onDistrict={row => go({ date: scope.date, regionCode: row.regionCode, districtCode: row.districtCode })} /></div>}
    <div className={`daily-report-tabs status-tabs status-tabs-count-${shownViews.length}`} role="tablist" aria-label="전도 일보 보기" onKeyDown={event => { const at = shownViews.findIndex(([key]) => key === view), next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: shownViews.length - 1 }[event.key]; if (next === undefined) return; event.preventDefault(); const key = shownViews[(next + shownViews.length) % shownViews.length][0]; choose(key); document.getElementById('daily-report-tab-' + key)?.focus(); }}>
      {shownViews.map(([key, label, glyph]) => <button key={key} id={'daily-report-tab-' + key} type="button" className="btn" role="tab" aria-controls="daily-report-content" aria-selected={key === view} tabIndex={key === view ? 0 : -1} disabled={blocked} onClick={() => choose(key)}><Icon name={glyph} /><span>{tabText(key, label)}</span></button>)}</div>
    <div id="daily-report-content" className="daily-report-view" role="tabpanel" aria-labelledby={'daily-report-tab-' + view} aria-busy={blocked} inert={blocked}>{!context ? null : view === 'deletions' ? <Deletions query={deletions} onChanged={reload} />
      : view === 'report' ? <DailyReports {...{ scope, context, admin, manage }} /> : !scope.districtCode ? <Notice>{districts.length ? '구역과 일자를 선택한 뒤 조회하세요.' : '조회할 수 있는 구역이 없습니다.'}</Notice>
      : view === 'targets' ? <>{!focused && <Holds scope={scope} canRestore={permission.write && context.writable !== false && !cutoff} cutoff={cutoff} onRestored={result => { if (result.date !== scope.date && unsaved) { toast('오늘 날짜로 복귀했습니다. 작성 중인 활동 상태는 유지했습니다. 오늘 일자로 조회하면 대상자를 볼 수 있습니다.', 'info'); reload(); } else if (result.date === scope.date) reload(); else move({ date: result.date, regionCode: result.regionCode, districtCode: result.districtCode }); }} />}
        <Targets key={districtKey(scope) + scope.date} {...{ scope, context, canWrite, focused, draftHelp }} onAll={() => setFocused('')} onSaved={reload} /></>
      : <Roster {...{ scope, context, canWrite, draft }} onChange={values => setTyped(current => ({ ...current, ...values }))} onBusy={setBusy} onSaved={() => { setTyped({}); reload(); }} />}</div></Page>;
}

function Confirmation({ scope, context, regions, admin, write, editable, cutoff, draftHelp, run, onDistrict }: { scope: Scope; context: Row; regions: Row[]; admin: boolean; write: boolean; editable: boolean; cutoff: string | null; draftHelp: string; run: (endpoint: string, body: Row, text: string) => Promise<void>; onDistrict: (row: Row) => void }) {
  const mine = regions.find(row => row.regionCode === scope.regionCode), name = (context.districts as Row[]).find(row => districtKey(row) === districtKey(scope))?.name || '선택 구역', body = { ...scope };
  const state = admin ? (mine?.finalized ? '최종 확정된 일보입니다. 관리자는 확정 상태를 유지한 채 수정할 수 있습니다. ' : '구역 일보가 확정되었습니다. 관리자는 확정을 취소하지 않고 수정할 수 있습니다. ') + draftHelp : mine?.finalized ? '관리자가 최종 확정한 일보입니다. 조회만 가능하며 수정은 관리자만 할 수 있습니다.' : '구역 일보가 확정되어 수정할 수 없습니다. 수정하려면 구역 확정을 먼저 취소해 주세요.';
  return <>{admin && regions.map(region => { const all: Row[] = region.districts, done = all.filter(row => row.confirmed).length, old = historicalCutoff(scope.date, region.latestConfirmedDate);
      return <section key={region.regionCode} className="panel daily-finalization"><header><div><strong>{region.name} 확정 현황</strong><p className="muted">{done} / {all.length}개 구역 확정</p></div>{!old && <Button look={region.finalized ? 'small' : 'primary small'} disabled={!write || region.writable === false} onClick={() => void run(region.finalized ? 'unfinalize' : 'finalize', { date: scope.date, regionCode: region.regionCode }, region.finalized ? '최종 확정을 취소하시겠습니까? 구역별 확정은 유지됩니다.' : `${scope.date} ${region.name} 일보를 최종 확정하시겠습니까? 미확정 구역도 저장된 자료와 반영 가능한 대상자 임시 변경으로 확정합니다. 이후에는 관리자만 수정할 수 있습니다.`)}>{region.finalized ? '최종 확정 취소' : '최종 일보 확정'}</Button>}</header>
        <div className="daily-confirmation-districts">{all.map(row => <Button key={row.districtCode} look={row.confirmed ? 'small daily-district-confirmed' : 'small ghost'} onClick={() => onDistrict(row)}>{row.name} · {row.confirmed ? '확정' : '미확정'}</Button>)}</div>{region.finalized && <Badge kind="ok">최종 확정</Badge>}
        {old ? <p className="muted daily-finalization-help">{old}보다 이전인 지역 일보는 최종 확정하거나 취소할 수 없습니다.</p> : !region.finalized && <p className="muted daily-finalization-help">관리자는 구역별 확정 여부와 관계없이 저장된 자료를 최종 확정할 수 있습니다.</p>}</section>; })}
    {scope.districtCode && <section className="panel daily-district-confirmation"><strong>{scope.date} · {name}</strong>{cutoff ? <p className="muted">최신 확정일 {cutoff}보다 이전인 전도일보는 조회만 할 수 있습니다.</p>
      : context.confirmed ? <><p className="muted">{state}</p>{editable && admin && context.pendingChanges?.length > 0 && <Button look="primary" onClick={() => void run('confirm', body, '관리자 수정 내용을 대상자 정보와 확정 일보에 반영하시겠습니까? 확정 상태는 유지됩니다.')}>수정 반영</Button>}{editable && !mine?.finalized && <Button look="small" onClick={() => void run('unconfirm', body, '구역 일보 확정을 취소하고 다시 수정하시겠습니까? 이미 대상자 관리에 반영된 원본은 자동으로 되돌리지 않습니다.')}>구역 확정 취소</Button>}</>
      : <><p className="muted">{draftHelp} 확정 취소는 이미 반영된 원본을 자동 복원하지 않습니다.</p>{editable && <Button look="primary" onClick={() => void run('confirm', body, scope.date + ' 구역 일보를 확정하시겠습니까? 확정 후에는 확정을 취소해야 수정할 수 있습니다.')}>구역 일보 확정</Button>}</>}</section>}</>;
}
