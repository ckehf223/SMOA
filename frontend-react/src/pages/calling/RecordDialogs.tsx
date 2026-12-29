import { useQuery } from '@tanstack/react-query';
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { useCurrentItem, useReport } from '../../hooks/useData';
import { todayInSeoul } from '../../lib/dates';
import { queryString, type Values } from '../../lib/query';
import type { Row } from '../../types/common';
import { manage } from './Records';
import { copyCallingText } from './copy';
import { callingReportText, initialReportDay, reportRange } from './report';

interface Props { onClose: () => void; onSaved: () => void }
function CallingDialog({ title, busy = false, onClose, children }: { title: string; busy?: boolean; onClose: () => void; children: ReactNode }) {
  const id = useId();
  return <Dialog className="panel calling-dialog" labelledBy={id} onClose={onClose} locked={busy}><header className="calling-dialog-head"><h2 id={id}>{title}</h2><Button look="ghost calling-dialog-close" aria-label="닫기" disabled={busy} onClick={onClose}>×</Button></header>{children}</Dialog>;
}

const modes = { daily: '일일 결과', weekly: '주간 결과', range: '조회 기간' }, hints = { daily: '연결 명단은 콜링자/인도자/대상자 순입니다.', weekly: '토요일부터 금요일까지의 누적 결과입니다.', range: '현재 조회 기간의 결과입니다.' };
export function ReportDialog({ summary, filters, params, today, onClose }: { summary: Row; filters: Values; params: string; today: string; onClose: () => void }) {
  const [mode, setMode] = useState<keyof typeof modes>('daily'), [day, setDay] = useState(() => initialReportDay(filters, today)), [message, setMessage] = useState(''), preview = useRef<HTMLTextAreaElement>(null), range = mode === 'range' || !day ? null : reportRange(day, mode === 'weekly'), search = new URLSearchParams(params), same = !!range && range.from === filters.from && range.to === filters.to;
  if (range) for (const [key, value] of Object.entries(range)) search.set(key, value);
  const query = useReport<Row>(range && !same ? `${manage}/summary?${search}` : null), data = same ? summary : query.stale || query.fetching || query.error ? undefined : query.data, text: string = mode === 'range' ? summary.report ?? '' : range && data ? callingReportText(data, range) : '', filtered = !!(filters.caller || filters.search.trim() || filters.district || filters.result);
  useLayoutEffect(() => { if (preview.current) preview.current.scrollTop = 0; }, [text]);
  async function copy() {
    const area = preview.current;
    if (!area || !text) return;
    const copied = await copyCallingText(text, area);
    if (area.isConnected && area.value === text) setMessage(copied ? '보고 내용을 복사했습니다.' : '자동 복사가 되지 않아 내용을 선택했습니다. 직접 복사해 주세요.');
  }
  const status = message || (mode !== 'range' && !day ? '기준일을 선택해 주세요.' : mode !== 'range' && !data ? query.error ? errorMessage(query.error) : '콜링 결과를 조회하고 있습니다.' : (filtered ? '현재 조회 조건 적용 · ' : '') + hints[mode]);
  return <CallingDialog title="콜링 결과 보고 복사" onClose={onClose}><div className="calling-editor calling-report-editor"><div className="calling-report-modes" role="group" aria-label="보고 종류">{(Object.keys(modes) as (keyof typeof modes)[]).map(key => <Button key={key} look={key === mode ? 'small primary' : 'small'} aria-pressed={key === mode} onClick={() => { setMode(key); setMessage(''); }}>{modes[key]}</Button>)}</div>
    {mode !== 'range' && <Field label="기준일"><DateInput label="기준일" value={day} min="1000-01-01" max="9999-12-31" required clearOnInvalid onChange={value => { setDay(value); setMessage(''); }} /></Field>}
    <div className="muted" role="status">{status}</div>
    <textarea ref={preview} className="calling-report-preview" aria-label="복사할 보고 내용" readOnly rows={15} value={text} />
    <div className="actions calling-dialog-foot"><Button look="primary" disabled={!text} onClick={() => void copy()}>{modes[mode]} 복사</Button></div>
  </div></CallingDialog>;
}

export function RecordEditor({ record, options, today, onClose, onSaved }: Props & { record?: Row; options: Row; today?: string }) {
  const id = useId(), rounds = [...new Set<string>(['신규', ...(options.rounds as Row[]).map(row => row.label), ...(record?.roundLabel ? [record.roundLabel] : [])])], [target, setTarget] = useState<Row | null>(null), [text, setText] = useState(''), [asked, setAsked] = useState<string | null>(null), [date, setDate] = useState<string>(record?.date || today || todayInSeoul()), [round, setRound] = useState<string>(record?.roundLabel || '신규'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const query = useQuery({ queryKey: ['report', 'calling-targets', asked], enabled: asked !== null, staleTime: 0, gcTime: 0, queryFn: ({ signal }) => api.get<Row[]>(manage + '/targets' + queryString({ q: asked }) , { signal }) }), shown: Row | undefined = target ?? (record && { ...record, code: record.personCode, name: record.personName }), find = () => { const next = text.trim(); if (next === asked) void query.refetch(); else setAsked(next); };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!shown) return setError('대상자를 선택해 주세요.');
    const get = (name: string) => String(new FormData(event.currentTarget).get(name) ?? ''), body = { personId: target?.id, date, time: get('time'), caller: get('caller'), round: round || get('customRound'), result: get('result'), notes: get('notes'), rowVersion: record?.rowVersion };
    setBusy(true); setError('');
    try { await (record ? api.write('PUT', `${manage}/items/${encodeURIComponent(record.id)}`, body) : api.write('POST', manage + '/items', body)); toast(record ? '콜링 기록을 수정했습니다.' : '콜링 기록을 추가했습니다.', 'ok'); onClose(); onSaved(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); }
  }
  return <CallingDialog title={record ? '콜링 기록 수정' : '콜링 기록 추가'} busy={busy} onClose={onClose}><form className="calling-editor" aria-busy={busy} onSubmit={submit}><div style={{ display: 'contents' }} inert={busy}><div className="calling-picker"><div className="row calling-picker-search"><Field label={record ? '대상자 변경' : '대상자 검색'}><input type="search" maxLength={100} placeholder="이름 또는 식별번호" autoComplete="off" value={text} onChange={event => { setText(event.target.value); setAsked(null); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); find(); } }} /></Field><Button onClick={find}>대상자 조회</Button></div>
      <div className="calling-target-results" aria-live="polite">{asked !== null && (query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : !query.data ? <Notice>대상자를 조회하고 있습니다.</Notice> : query.data.length ? <ul className="calling-picker-matches" aria-label="조회한 대상자">{query.data.map(row => <li key={row.id}><div><strong>{row.name}</strong><p className="muted">{[row.code, row.districtName, row.introducer && '인도자 ' + row.introducer, row.findingDate].filter(Boolean).join(' · ')}</p></div><Button look="small" aria-label={row.name + ' 대상 선택'} onClick={() => { setTarget(row); setAsked(null); setError(''); }}>선택</Button></li>)}</ul> : <Notice>검색 조건에 맞는 대상자가 없습니다.</Notice>)}</div>
      {shown && <div className="calling-selected-target" role="group" aria-label="선택한 대상자"><strong>{shown.name}</strong><p className="muted">{[shown.code, shown.introducer && '인도자 ' + shown.introducer, shown.districtName].filter(Boolean).join(' · ')}</p>{!target && record?.personUnlinked && <p className="calling-target-name muted" role="status">대상자 미연결</p>}</div>}</div>
    <div className="calling-field-grid"><Field label="콜링날짜 *"><DateInput label="콜링날짜" value={date} required onChange={setDate} /></Field><Field label="콜링시간"><input name="time" type="time" step={1} defaultValue={record?.time || ''} /></Field><Field label="콜링자 *"><input name="caller" maxLength={100} required list={id + 'callers'} defaultValue={record?.caller || ''} /></Field><Field label="차수 *"><Select value={round} options={[...rounds, ['', '직접 입력']]} onValue={setRound} /></Field>
      {round === '' && <Field label="직접 입력할 차수 *"><input name="customRound" maxLength={60} placeholder="예: 5차, 수능인원" required autoFocus /></Field>}<Field label="콜링결과 *"><input name="result" maxLength={100} required list={id + 'results'} defaultValue={record?.resultText || ''} /></Field></div><Field label="특이사항"><textarea name="notes" maxLength={5000} rows={3} defaultValue={record?.notes || ''} /></Field>
    <datalist id={id + 'callers'}>{(options.callers as string[]).map(value => <option key={value} value={value} />)}</datalist><datalist id={id + 'results'}>{(options.results as string[]).map(value => <option key={value} value={value} />)}</datalist></div>
    <div role="status">{error ? <Notice kind="error">{error}</Notice> : busy && '콜링 기록을 저장하고 있습니다.'}</div><div className="actions calling-dialog-foot"><Button look="ghost" disabled={busy} onClick={onClose}>취소</Button><Button look="primary" type="submit" disabled={busy}>{busy ? '저장 중…' : record ? '수정 저장' : '콜링 기록 저장'}</Button></div></form></CallingDialog>;
}

export function TargetDetail({ row, onClose }: { row: Row; onClose: () => void }) {
  const id = useId(), query = useCurrentItem<Row>('/api/programs/people/items/' + encodeURIComponent(row.personId)), target = query.data;
  const details: [string, unknown][] = target ? [['식별번호', target.code], ['이름', target.name], ['성별', target.gender], ['나이', target.age], ['구역', row.districtName], ['인도자', target.introducerName || row.introducer], ['담당자', target.worker], ['단계', target.stageId], ['찾은 날짜', target.dateUnknown ? '미상' : target.foundDate], ['찾은 시간', target.foundTime], ['찾은 장소', target.place], ['사용 도구', target.tool]] : [];
  return <Dialog className="panel calling-target-detail" labelledBy={id} onClose={onClose}><h2 id={id}>대상자 상세</h2>{query.error ? <LoadError error={query.error} retry={query.reload} /> : !target ? <Notice>대상자를 조회하고 있습니다.</Notice> : <dl className="detail">{details.flatMap(([label, value]) => [<dt key={label}>{label}</dt>, <dd key={label + 'v'}>{String(value ?? '—')}</dd>])}</dl>}<Button onClick={onClose}>닫기</Button></Dialog>;
}
