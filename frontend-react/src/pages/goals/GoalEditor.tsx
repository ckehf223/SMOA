import '@legacy-css/goal-period-dialog.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { calendarPeriod, shiftDay } from '../../lib/dates';
import { districtKey, districtName, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { District, Row } from '../../types/common';

export const goalsBase = '/api/programs/goals', periodsUrl = goalsBase + '/data/periods';
const MIN = '1000-01-01', MAX = '9999-12-31', number = (value: unknown) => value === null || value === undefined ? '—' : Number(value).toLocaleString('ko-KR');
export const periodKey = (row: Row) => JSON.stringify([row.regionCode || '', row.districtCode || '', row.className || '', row.from, row.to]);
export function periodRows(data: Row): Row[] {
  if (Array.isArray(data.periods)) return data.periods;
  const groups = new Map<string, Row>();
  for (const item of data.items as Row[]) { const key = periodKey(item), row = groups.get(key) ?? { ...item, targets: {}, actuals: {} }; row.targets[item.stageId] = item.target; row.actuals[item.stageId] = item.actual; groups.set(key, row); }
  return [...groups.values()];
}
async function fetchPeriod(scope: Row) {
  const { regionCode, districtCode, className, from, to } = scope;
  const matches = periodRows(await api.get<Row>(goalsBase + '/data/list' + queryString({ regionCode, districtCode, className, from, to }))).filter(row => periodKey(row) === periodKey(scope));
  if (matches.length > 1) throw new Error('같은 구역·반·기간에 등록된 목표가 여러 건입니다.');
  return matches[0] ?? null;
}
interface Draft { mode: string; unit: string; district: string; className: string; from: string; to: string }
type Targets = Record<string, string>;
const scopeOf = (draft: Draft) => { const { regionCode, districtCode } = splitDistrict(draft.district); return { regionCode: regionCode || null, districtCode: districtCode || null, className: draft.mode === 'class' ? draft.className : null, from: draft.from, to: draft.to }; };
const valid = ({ from, to }: Draft) => !!from && !!to && from >= MIN && to <= MAX && from <= to;
const toAll = (draft: Draft) => !draft.district || (draft.mode === 'class' && !draft.className);

/** 구역·반의 기간 목표를 단계별로 한 번에 입력한다. 새 입력은 기간을 고를 때마다 이미 등록된 목표를 불러온다. */
export function GoalEditor({ data, initial, original, classMode, weekStart, onClose, onSaved }: { data: Row; initial: { district: string; className: string; from: string; to: string }; original: Row | null; classMode: boolean; weekStart: number; onClose: () => void; onSaved: () => void }) {
  const stages = data.stages as Row[], read = (row: Row | null): Targets => Object.fromEntries(stages.map(({ code }) => [code, String(row?.targets?.[code] ?? '')]));
  const [draft, setDraft] = useState<Draft>(() => {
    if (original) return { mode: original.className ? 'class' : 'district', unit: original.periodUnit || 'custom', district: districtKey(original), className: original.className || '', from: original.from, to: original.to };
    const [from, to] = initial.from || initial.to ? [initial.from, initial.to] : calendarPeriod('week', weekStart);
    const unit = (['week', 'month'] as const).find(kind => { if (!from || !to) return false; const [a, b] = calendarPeriod(kind, weekStart, from); return a === from && b === to; }) ?? 'custom';
    return { mode: classMode ? 'class' : 'district', unit, district: initial.district, className: initial.className, from, to };
  });
  const [targets, setTargets] = useState<Targets>(() => read(original)), [base, setBase] = useState<Targets>(() => read(original)), [active, setActive] = useState(original), [settled, setSettled] = useState(!!original);
  const [busy, setBusy] = useState<'' | 'copy' | 'save'>(''), [before, setBefore] = useState<Targets | null>(null), [status, setStatus] = useState(''), [copyText, setCopyText] = useState(''), [error, setError] = useState(''), [retry, setRetry] = useState(false);
  const lookup = useRef(0), alert = useRef<HTMLParagraphElement>(null), saving = busy === 'save', usable = settled && valid(draft) && !saving;

  async function load(next: Draft) {
    const request = ++lookup.current;
    setError(''); setActive(null); setSettled(false); setTargets(read(null)); setBase(read(null)); setBefore(null); setCopyText(''); setRetry(false); setBusy('');
    if (!valid(next)) return setStatus('구역 또는 반과 유효한 시작일·종료일을 선택해 주세요.');
    if (toAll(next)) { setSettled(true); return setStatus('전주 복사를 누르면 구역·반별 지난주 목표를 이 기간에 각각 저장합니다.'); }
    setStatus('선택한 기간의 목표를 조회하고 있습니다.');
    try {
      const row = await fetchPeriod(scopeOf(next));
      if (request !== lookup.current) return;
      setActive(row); setTargets(read(row)); setBase(read(row)); setSettled(true); setStatus(row ? '등록된 기간 목표를 불러왔습니다.' : '새 기간 목표입니다.');
    } catch (failure) { if (request === lookup.current) { setStatus(errorMessage(failure)); setRetry(true); } }
  }
  useEffect(() => { if (!original) void load(draft); return () => { lookup.current++; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function choose(patch: Partial<Draft>) {
    if (saving) return;
    const next = { ...draft, ...patch };
    if (next.unit !== 'custom' && (patch.unit || patch.from) && next.from) [next.from, next.to] = calendarPeriod(next.unit as 'week' | 'month', weekStart, next.from);
    if (settled && periodKey(scopeOf(next)) === periodKey(scopeOf(draft))) return setDraft(next);
    if (stages.some(({ code }) => targets[code] !== base[code]) && !window.confirm('선택을 바꾸면 이 기간에 입력한 내용이 사라집니다. 계속하시겠습니까?')) return;
    setDraft(next);
    void load(next);
  }
  async function copyPrevious() {
    const scope = scopeOf(draft), previous = { ...scope, from: shiftDay(draft.from, -7), to: shiftDay(draft.to, -7) }, label = previous.from + ' ~ ' + previous.to, request = lookup.current;
    if (previous.from < MIN) return setCopyText('조회할 수 있는 이전 기간이 없습니다.');
    if (!original && toAll(draft)) {
      if (!window.confirm(`${label}의 구역·반별 목표를 이 기간에 각각 저장합니다. 복사되는 단계의 기존 값은 바뀝니다. 계속하시겠습니까?`)) return;
      setBusy('save'); setCopyText('지난주 목표를 복사해 저장하고 있습니다.');
      try {
        const { matched, updated } = await api.write<Row>('POST', periodsUrl + '/copy-previous-week', { ...scope, classMode: draft.mode === 'class', allDistricts: !scope.districtCode, allClasses: draft.mode === 'class' && !scope.className });
        if (!matched) setCopyText(label + '에 선택 범위의 목표가 없습니다.');
        else { toast(updated ? `${number(updated)}개 구역·반의 목표를 복사해 저장했습니다.` : '이 기간의 목표가 이미 지난주 값과 같습니다.', 'ok'); onSaved(); onClose(); }
      } catch (failure) { setCopyText(errorMessage(failure)); }
      return setBusy('');
    }
    setBusy('copy'); setCopyText(label + ' 목표를 확인하고 있습니다.');
    try {
      const row = await fetchPeriod(previous);
      if (request !== lookup.current) return;
      if (!row) setCopyText(label + '에 같은 구역·반의 목표가 없습니다.');
      else { setBefore(targets); setTargets(read(row)); setCopyText(label + ' 목표를 입력란에 채웠습니다. 저장을 누르면 이 기간에 반영됩니다.'); }
    } catch (failure) { if (request === lookup.current) setCopyText(errorMessage(failure)); }
    if (request === lookup.current) setBusy('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!usable || busy) return;
    const scope = scopeOf(draft), values = Object.fromEntries(stages.map(({ code }) => [code, targets[code] === '' ? null : Number(targets[code])])), batch = !original && toAll(draft);
    setError('');
    try {
      if (Object.values(values).every(value => value === null)) { if (!active) throw new Error('한 단계 이상의 목표 건수를 입력해 주세요.'); if (!window.confirm('이 기간에 등록한 모든 단계 목표를 해제하시겠습니까?')) return; }
      if (batch && !window.confirm('권한 내 선택한 구역·반의 이 기간 목표에 입력한 값을 각각 복사합니다. 같은 단계의 기존 값도 바뀝니다. 계속하시겠습니까?')) return;
      setBusy('save');
      if (batch) { const { updated } = await api.write<Row>('POST', periodsUrl + '/batch', { ...scope, targets: values, allDistricts: !scope.districtCode, allClasses: draft.mode === 'class' && !scope.className }); toast(`${number(updated)}개 기간 목표에 복사했습니다.`, 'ok'); }
      else { await api.write(active?.id ? 'PUT' : 'POST', periodsUrl + (active?.id ? '/' + encodeURIComponent(active.id) : ''), { ...scope, targets: values, ...(active?.id ? { version: active.version } : {}) }); toast('저장되었습니다.', 'ok'); }
      onSaved(); onClose();
    } catch (failure) { setError(errorMessage(failure)); setBusy(''); requestAnimationFrame(() => alert.current?.focus()); }
  }
  const locked = !!original || saving, districts = original && districtKey(original) && !data.districts.some((row: District) => districtKey(row) === districtKey(original)) ? [...data.districts, original] : data.districts;
  return <Dialog onClose={onClose} locked={saving} className="goal-period-dialog" labelledBy="goal-period-dialog-title"><header className="goal-dialog-head"><h2 id="goal-period-dialog-title">{original ? '기간 목표 상세 · 수정' : '구역·반 목표 한 번에 입력'}</h2><Button look="ghost" className="goal-dialog-close" aria-label="닫기" disabled={saving} onClick={onClose}>×</Button></header>
    <form onSubmit={submit} onInput={() => setError('')} aria-busy={saving}><div className="goal-dialog-body"><div className="goal-dialog-fields">
      <Field label="목표 대상"><Select value={draft.mode} disabled={locked} options={[['district', '구역별'], ['class', '반별']]} onValue={mode => choose({ mode })} /></Field>
      <Field label="기간 단위"><Select value={draft.unit} disabled={locked} options={[['week', '주별'], ['month', '월별'], ['custom', '직접 지정']]} onValue={unit => choose({ unit })} /></Field>
      <Field label="시작일"><DateInput label="시작일" value={draft.from} min={MIN} max={MAX} required readOnly={locked} onChange={from => choose({ from })} /></Field>
      <Field label="종료일"><DateInput label="종료일" value={draft.to} min={MIN} max={MAX} required readOnly={locked || draft.unit !== 'custom'} onChange={to => choose({ to })} /></Field>
      <Field label="구역 범위"><Select name="scope" value={draft.district} disabled={locked} options={[['', '전체 구역'], ...districts.map((row: District) => [districtKey(row), districtName(row)] as const)]} onValue={district => choose({ district })} /></Field>
      {draft.mode === 'class' && <Field label="반"><Select value={draft.className} disabled={locked} options={[['', '전체 반'], ...data.classes.filter((code: string) => code !== '0B' || original?.className === code).map((code: string) => [code, data.classOptions?.[code] || code] as const)]} onValue={className => choose({ className })} /></Field>}</div>
      <div className="goal-dialog-tools"><div className="actions"><Button disabled={!usable || !!busy || !!before} onClick={() => void copyPrevious()}>전주 복사</Button>{before && <Button look="ghost" disabled={!usable || !!busy} onClick={() => { setTargets(before); setBefore(null); setCopyText('복사 전 입력으로 되돌렸습니다.'); }}>복사 취소</Button>}
        {retry && <Button look="ghost" onClick={() => void load(draft)}>목표 다시 조회</Button>}</div><p className="muted goal-entry-status" role="status">{status}</p><p className="muted goal-entry-status" role="status">{copyText}</p></div>
      <fieldset className="goal-entry-targets"><legend>단계별 목표 건수</legend><div className="goal-entry-grid">{stages.map(({ code, name }, index) => <Field key={code} label={name}><input type="number" min={0} max={data.targetLimit} step={1} placeholder="—" inputMode="numeric" autoComplete="off" autoFocus={!!original && !index}
        disabled={!usable || busy === 'copy'} value={targets[code]} onChange={event => setTargets({ ...targets, [code]: event.target.value })} /></Field>)}</div><p className="muted">빈칸은 미설정으로 저장됩니다. 0건은 숫자 0으로 입력하세요.</p></fieldset></div>
      <footer className="goal-dialog-foot">{error && <p ref={alert} className="goal-dialog-error" role="alert" tabIndex={-1}>{error}</p>}<div className="actions"><Button disabled={saving} onClick={onClose}>취소</Button><Button look="primary" type="submit" disabled={!usable || !!busy}>{saving ? '저장 중…' : '전체 단계 목표 저장'}</Button></div></footer></form></Dialog>;
}
