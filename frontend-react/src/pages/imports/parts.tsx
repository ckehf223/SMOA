import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, Notice } from '../../components/ui/basic';
import { DataTable, type Column } from '../../components/ui/DataTable';
import type { Row } from '../../types/common';

export const API = '/api/programs/daily';
/** 화면이 바뀌거나 입력을 고치면 앞선 요청의 결과를 버린다. */
export function useSerial() {
  const serial = useRef(0);
  useEffect(() => () => { serial.current++; }, []);
  return { next: () => ++serial.current, is: (value: number) => serial.current === value };
}
/** 한글 메모장 파일(EUC-KR)도 읽는다. */
export function TextFile({ label, max, onText, onError }: { label: string; max: number; onText: (text: string) => void; onError: (message: string) => void }) {
  const latest = useRef<File | null>(null);
  async function read(file?: File) {
    latest.current = file ?? null;
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('2MB 이하의 일보 텍스트를 선택하세요.');
      const bytes = await file.arrayBuffer(); let text: string;
      if (latest.current !== file) return;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('euc-kr').decode(bytes); }
      if (text.length > max) throw new Error('일보 원문 길이를 확인하세요.');
      onText(text);
    } catch (error) { onError(errorMessage(error)); }
  }
  return <input type="file" accept=".txt,.tsv,text/plain" aria-label={label} onChange={event => void read(event.target.files?.[0])} />;
}
export function Grid({ id, columns, rows, paging }: { id: string; columns: Column<Row>[]; rows: readonly Row[]; paging?: false }) {
  return <DataTable id={'daily.' + id} label={id} columns={columns} rows={rows} rowKey={(_row, index) => index} empty="표시할 자료가 없습니다." paging={paging} />;
}
export const Section = ({ title, children, onToggle }: { title: string; children: ReactNode; onToggle?: (open: boolean) => void }) => <details className="daily-wb-note daily-wb-settings" onToggle={event => { if (event.target === event.currentTarget) onToggle?.(event.currentTarget.open); }}><summary>{title}</summary><div className="daily-wb-stack">{children}</div></details>;

export interface Cumulative { base: File | null; fresh: boolean; password: string }
export const paired = ({ base, fresh }: Cumulative) => !!base || fresh;
export function attach(body: FormData, { base, password }: Cumulative) { if (base) { body.append('file', base); body.append('password', password); } return body; }
export function CumulativeSelection({ value, defaultFresh = false, onChange }: { value: Cumulative; defaultFresh?: boolean; onChange: (value: Cumulative) => void }) {
  const file = useRef<HTMLInputElement>(null), pick = (base: File | null, fresh: boolean) => { if (!base) file.current!.value = ''; onChange({ base, fresh, password: '' }); };
  return <div className="daily-wb-note daily-wb-stack daily-wb-cumulative"><div><strong>누적 엑셀</strong><p>기존 보고용 엑셀을 선택하면 활동수, 찾기DB, 교사DB에 일보를 반영한 누적본과 일보 정리본을 각각 저장합니다. 다음 일보를 반영할 때는 저장된 누적본을 선택하세요.</p><p>구역·인도자·대상자명으로 진행 중인 기록을 찾습니다. 최초 만픽 등록은 행의 날짜를 찾B일과 만픽일에 함께 기록합니다. 교사DB에 새 행을 추가할 때는 합B부터 보고된 단계까지 보고일로 입력합니다.</p></div>
    <div className="daily-wb-row"><div className="daily-wb-row"><Button onClick={() => file.current?.click()}>누적 엑셀 선택</Button><Button aria-pressed={value.fresh} onClick={() => pick(null, true)}>새 누적 엑셀</Button><Button hidden={!value.base && (!value.fresh || defaultFresh)} onClick={() => pick(null, defaultFresh)}>선택 해제</Button><input ref={file} type="file" accept=".xlsx" hidden aria-label="기존 누적 엑셀" onChange={event => { const base = event.target.files?.[0]; if (base) pick(base, false); }} /></div>
      <Field label="엑셀 열기 비밀번호 (선택)"><input type="password" autoComplete="off" maxLength={255} disabled={!value.base} value={value.password} onChange={event => onChange({ ...value, password: event.target.value })} /></Field></div><span className="muted" role="status">{value.base?.name || (value.fresh ? '새 누적 엑셀' : '일반 일보 변환')}</span></div>;
}
export type PairFile = readonly [name: string, url: string];
export async function savePair(route: string, body: FormData, date: string): Promise<PairFile[]> {
  const parts = await api.files(`${API}/export/${route}.xlsx?pair=true`, body), files = ([['clean', '일보분석-'], ['cumulative', '누적-']] as const).map(([key, name]) => [parts.get(key), `${name}${date}.xlsx`] as const);
  if (!files.every(([blob]) => blob instanceof Blob && blob.size)) throw new Error('두 엑셀 파일을 받지 못했습니다. 다시 저장해 주세요.');
  return files.map(([blob, name]) => [name, URL.createObjectURL(blob as Blob)]);
}
export function PairLinks({ files }: { files: PairFile[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelectorAll('a').forEach(link => link.click()); return () => { setTimeout(() => files.forEach(([, url]) => URL.revokeObjectURL(url)), 60_000); }; }, [files]);
  return <div className="daily-wb-note daily-wb-stack"><strong>일보·누적 엑셀 다운로드</strong><p>다운로드가 차단된 파일은 아래 파일명을 눌러 받으세요.</p><div ref={box} className="daily-wb-row">{files.map(([name, url]) => <a key={url} className="btn" href={url} download={name}>{name}</a>)}</div></div>;
}

/** 반영 미리보기에서 받은 확인 번호로 한 번만 저장한다. 다른 곳에서 먼저 바뀌었으면 다시 미리보기해야 한다. */
export function useApply(preview: Row | null) {
  const [state, setState] = useState<{ preview: Row | null; busy: boolean; stale: boolean; done: Row | null; error: string }>({ preview: null, busy: false, stale: false, done: null, error: '' }), current = state.preview === preview ? state : { preview, busy: false, stale: false, done: null, error: '' }, live = useRef(preview); live.current = preview;
  async function run() {
    if (!preview?.token || current.busy || current.stale || current.done) return;
    setState({ ...current, busy: true, error: '' });
    try { const done = await api.post<Row>(API + '/workbook/apply', { token: preview.token }); if (live.current === preview) setState({ ...current, busy: false, done }); }
    catch (error) { if (live.current === preview) setState({ ...current, busy: false, stale: (error as { status?: number }).status === 409, error: errorMessage(error) }); }
  }
  return { ...current, run, ready: !!preview?.token && !current.busy && !current.stale && !current.done, label: preview?.token ? preview.result.changes + '건 반영' : '선택한 시트 반영' };
}
const rowColumns = (rows: Row[]): Column<Row>[] => [['sheet', '시트'], ['row', '행'], ['district', '구역'], ['name', '이름'], ['action', '처리'], ...(rows.some(row => row.dropReason) ? [['dropReason', '탈락사유']] : []), ['detail', '확인 사항']].map(([key, label]) => ({ key, label }));
export function Review({ preview, date, apply, hideApply }: { preview: Row; date?: string; apply: ReturnType<typeof useApply>; hideApply?: boolean }) {
  const { result } = preview, [chosen, setChosen] = useState<readonly [string, string] | null>(null);
  if (apply.done) return <Notice kind="success">{apply.done.changes}건을 저장했습니다. 동일 {apply.done.skipped}건과 확인 필요 {apply.done.warnings || 0}건은 건너뛰었습니다.</Notice>;
  const summary = <p>전체 {result.total}건 · 반영 {result.changes}건 · 동일 {result.skipped}건 · 확인 필요 {result.warnings || 0}건 · 입력 오류 {result.errors}건</p>, listed: Row[] = result.rows;
  const counts: Record<string, Record<string, number>> = result.sheetCounts || listed.reduce((all: Row, row) => { const group = all[row.sheet] ||= {}; group[row.action] = (group[row.action] || 0) + 1; return all; }, {});
  const partial = (rows: Row[], total: number) => rows.length < total && <p className="muted">전체 미리보기 앞 {listed.length}행에 포함된 {rows.length}건을 표시합니다.</p>, picked = chosen && listed.filter(row => row.sheet === chosen[0] && row.action === chosen[1]);
  return <>{date ? <><p className="daily-wb-note">보고일 {date}</p><Grid id="반영 내역" paging={false} columns={[{ key: 'sheet', label: '시트', sort: false }, { key: 'actions', label: '반영 내역', sort: false, render: row => <div className="daily-wb-row">{Object.entries(row.actions as Record<string, number>).map(([action, count]) => <Button key={action} look="small" aria-pressed={chosen?.[0] === row.sheet && chosen?.[1] === action} onClick={() => setChosen([row.sheet, action])}>{action} {count}건</Button>)}</div> }]} rows={Object.entries(counts).map(([sheet, actions]) => ({ sheet, actions }))} />{summary}
      {chosen && picked && <div className="daily-wb-stack"><h4>{chosen[0]} · {chosen[1]} {counts[chosen[0]][chosen[1]]}건</h4><Grid key={chosen.join()} id="처리 내역" columns={rowColumns(picked)} rows={picked} />{partial(picked, counts[chosen[0]][chosen[1]])}</div>}
      {([['입력 오류', '수정 후 미리보기할 항목', result.errors], ['확인 필요', '확인할 항목', result.warnings]] as const).map(([key, label, total]) => { const items = listed.filter(row => row.action === key); return !!total && <details key={key} open className="daily-wb-note"><summary>{label} {total}건</summary>{items.length > 0 && <Grid id={label} columns={rowColumns(items)} rows={items} />}{partial(items, total)}</details>; })}</>
    : <section className="panel"><h3>저장 미리보기</h3>{summary}<Grid id="저장 미리보기" columns={rowColumns(listed)} rows={listed} />{result.total > listed.length && <p className="muted">앞 {listed.length}행 표시</p>}</section>}
    {!!preview.token && !hideApply && <div className="actions"><Button look="primary" disabled={!apply.ready} onClick={() => void apply.run()}>{apply.label}</Button></div>}{apply.error && <Notice kind="error">{apply.error}</Notice>}</>;
}
