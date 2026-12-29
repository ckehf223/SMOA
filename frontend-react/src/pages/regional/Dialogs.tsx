import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { column } from '../../components/report/Report';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { useCurrentItem } from '../../hooks/useData';
import { splitDistrict } from '../../lib/districts';
import type { Row } from '../../types/common';
import { base, codes, Grid, labelOf, monthName, num, StatusTag } from './views';

interface Props { onClose: () => void; onSaved: () => void }
/** 실행 중에는 닫기를 막고, 실패하면 이유를 남긴 채 창을 유지한다. */
function useTask() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return { busy, error, run: async (task: () => Promise<void>) => { setBusy(true); setError(''); try { await task(); } catch (failure) { setError(errorMessage(failure)); } setBusy(false); } };
}
function Modal({ title, task, onClose, closeText = '닫기', children, before, actions }: { title: string; task: ReturnType<typeof useTask>; onClose: () => void; closeText?: string; children: ReactNode; before?: ReactNode; actions?: ReactNode }) {
  const id = useId();
  return <Dialog className="panel regional-dialog" labelledBy={id} onClose={onClose} locked={task.busy}><h3 id={id}>{title}</h3>{children}<div className="regional-dialog-error" aria-live="polite">{task.error && <Notice kind="error">{task.error}</Notice>}</div><div className="regional-dialog-actions" inert={task.busy}>{before}<Button onClick={onClose}>{closeText}</Button>{actions}</div></Dialog>;
}

export function RecordEditor({ data, row, month, day, onClose, onSaved }: Props & { data: Row; row: Row; month: string; day: string }) {
  const task = useTask(), form = useId(), editing = !!row.id, undated = editing && !row.date, date: string = row.date || day || '', [picked, setPicked] = useState<string>(data.today ?? ''), [status, setStatus] = useState(String(row.status || '')), url = `${base}/data/items/${encodeURIComponent(row.id ?? '')}`, removeText = undated ? '이 달 기록 지우기' : '이 날짜 기록 지우기';
  const save = (work: () => Promise<unknown>, message: string) => void task.run(async () => { await work(); toast(message, 'ok'); onClose(); onSaved(); });
  return <Modal title={undated ? '월별 활동 상태 편집' : editing ? '일자별 활동 상태 편집' : '일자별 활동 상태 기록'} task={task} onClose={onClose} closeText="취소" actions={<Button look="primary" type="submit" form={form}>저장</Button>}
    before={editing && <Button look="danger" onClick={() => { if (confirm(removeText + '를 진행할까요?')) save(() => api.write('DELETE', `${url}?version=${encodeURIComponent(row.version)}`), '활동 상태 기록을 지웠습니다.'); }}>{removeText}</Button>}>
    <form id={form} className="regional-editor-form" onSubmit={event => { event.preventDefault(); save(() => editing ? api.write('PUT', url, { status: Number(status), version: row.version }) : api.write('POST', base + '/data/items', { status: Number(status), memberId: row.memberId, date: date || picked }), '활동 상태를 저장했습니다.'); }}>
      <p className="muted">{[row.memberName || row.name || '구성원', row.districtName, date || monthName(month)].filter(Boolean).join(' · ')}</p>{!editing && !date && <Field label="활동일"><DateInput label="활동일" value={picked} required onChange={setPicked} /></Field>}
      <Field label="활동 상태"><Select value={status} required options={[['', '상태 선택'], ...codes.map(code => [code, `${code} · ${labelOf(data, code)}`] as const)]} onValue={setStatus} /></Field></form></Modal>;
}

const rules = [['excludedText', '제외할 활동자', '구역|이름'], ['aliasesText', '이름 통합', '구역|이전 이름|현재 이름']] as const;
export function RuleEditor({ onClose, onSaved }: Props) {
  const task = useTask(), url = base + '/data/roster-rules', query = useCurrentItem<Row>(url), data = query.data, [typed, setTyped] = useState<Record<string, string>>({}), value = (key: string): string => typed[key] ?? data?.[key] ?? '', set = (key: string, text: string) => setTyped(current => ({ ...current, [key]: text }));
  const load = (key: string, file?: File) => file && void task.run(async () => { if (file.size > 100000) throw new Error('텍스트 파일의 크기를 확인해 주세요.'); set(key, await file.text()); });
  return <Modal title="활동자 제외·이름 통합" task={task} onClose={onClose} actions={data?.writable && <Button look="primary" onClick={() => void task.run(async () => { await api.write('PUT', url, { excludedText: value('excludedText'), aliasesText: value('aliasesText'), revision: data.revision }); toast('활동자 설정을 저장했습니다.', 'ok'); onClose(); onSaved(); })}>활동자 설정 저장</Button>}>
    <div className="regional-rule-fields">{query.error ? <LoadError error={query.error} retry={query.reload} /> : !data ? <Notice>설정을 불러오는 중입니다.</Notice> : <><p className="muted">지역활동기록에 적용할 제외·이름 통합 규칙을 지정합니다.</p><div className="regional-rule-grid">{rules.map(([key, label, format]) => <section key={key}><Field label={label} hint={`한 줄에 ${format} 형식으로 입력하세요.`}><textarea rows={5} maxLength={20000} spellCheck={false} readOnly={!data.writable} value={value(key)} onChange={event => set(key, event.target.value)} /></Field>
      {data.writable && <Field label={label + ' 파일 불러오기'}><input type="file" accept=".txt,.tsv,text/plain,text/tab-separated-values" onChange={event => { load(key, event.target.files?.[0]); event.target.value = ''; }} /></Field>}</section>)}</div></>}</div></Modal>;
}

export function ReportText({ label, report, onClose }: { label: string; report: Row; onClose: () => void }) {
  const task = useTask(), text = useRef<HTMLTextAreaElement>(null);
  return <Modal title={label + ' 활동 집계'} task={task} onClose={onClose} actions={<Button look="primary" onClick={() => void task.run(async () => { try { await navigator.clipboard.writeText(report.text || ''); } catch { text.current!.focus(); text.current!.select(); throw new Error('텍스트를 선택했습니다. 복사 키를 눌러 주세요.'); } toast('활동 집계 텍스트를 복사했습니다.', 'ok'); })}>텍스트 복사</Button>}>
    <div className="regional-report-preview"><p className="muted">{report.from} ~ {report.to}</p><Field label="집계 텍스트"><textarea ref={text} readOnly rows={16} spellCheck={false} value={report.text || ''} /></Field></div></Modal>;
}

const results: Record<string, string> = { insert: '신규', replace: '변경', unchanged: '중복' };
export function ImportPreview({ data, file, month, scope, onClose, onSaved }: Props & { data: Row; file: File; month: string; scope: string }) {
  const task = useTask(), [preview, setPreview] = useState<Row | null>(null), started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const body = new FormData();
    body.set('file', file); body.set('month', month);
    if (scope) for (const [key, value] of Object.entries(splitDistrict(scope))) body.set(key, value);
    void task.run(async () => setPreview(await api.write<Row>('POST', base + '/import/preview', body)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const errors: Row[] = preview?.errors ?? [], edited = ((preview?.rows ?? []) as Row[]).filter(row => row.action !== 'unchanged');
  return <Modal title="지역활동기록 가져오기 미리보기" task={task} onClose={onClose} actions={preview?.canApply && preview.token && <Button look="primary" onClick={() => void task.run(async () => { const result = await api.write<Row>('POST', base + '/import/apply', { token: preview.token }); toast(`신규 ${num(result.inserted)}건 · 변경 ${num(result.replaced)}건을 반영했습니다.`, 'ok'); onClose(); onSaved(); })}>기록 적용</Button>}>
    <div className="regional-import-preview">{!preview ? task.busy && <Notice>엑셀 내용을 확인하는 중입니다.</Notice> : <><p className="muted">{file.name} · {num(preview.total)}행 확인</p><div className="regional-note regional-rates"><span>신규 <strong>{num(preview.insert)}</strong></span><span>변경 <strong>{num(preview.replace)}</strong></span><span>중복 <strong>{num(preview.unchanged)}</strong></span><span>오류 <strong>{num(errors.length)}</strong></span></div>
      {errors.length > 0 && <ul className="regional-import-errors">{errors.map((entry, index) => <li key={index}>{entry.row ? entry.row + '행 · ' : ''}{entry.message}</li>)}</ul>}{edited.length > 0 && <Grid title="엑셀 가져오기 미리보기" long flavor="preview" rows={edited} columns={[column('row', '행'), column('name', '이름'), column('district', '구역'), column('date', '기록일', row => row.date || monthName(row.month || month)), column('status', '적용할 상태', row => <StatusTag data={data} code={row.status} />), column('action', '결과', row => results[row.action] || '—')]} />}</>}</div></Modal>;
}
