import '@legacy-css/daily-activity-workbook.css';
import { useId, useState, type FormEvent } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { api, errorMessage } from '../../api/client';
import { Button, Field, Notice, Select } from '../../components/ui/basic';
import type { Column } from '../../components/ui/DataTable';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import { convertNotice, mask, noticeHeaders, type Request } from './convert';
import { API, Grid, Review, useApply, useSerial } from './parts';

type Region = readonly [string, string];
const kinds = ['적극적 활동', '소극적 활동', '대화', '콜링', '만남', ['custom', '직접 입력']] as const, clock = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

export function ActivityWork({ districts, regions }: { districts: Row[]; regions: Region[] }) {
  const { me, permission } = useProgram(), url = useTabSearch(), canSave = permission.write && !!me.permissions.activities?.write, serial = useSerial(), [importing, setImporting] = useState(() => canSave && url.get('import') === 'activity');
  const [value, setValue] = useState({ date: todayInSeoul(), region: regions[0][0], kind: '적극적 활동', custom: '', text: '' }), [output, setOutput] = useState<Awaited<ReturnType<typeof convertNotice>> | null>(null), [checked, setChecked] = useState<Request | null>(null), [preview, setPreview] = useState<Row | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), apply = useApply(preview);
  const set = (patch: Partial<typeof value>) => { serial.next(); setValue({ ...value, ...patch }); setOutput(null); setChecked(null); setPreview(null); setError(''); setBusy(false); };
  async function run(mode: 'convert' | 'preview' | 'download') {
    const now = serial.next(); setPreview(null); setError(''); setBusy(true);
    try {
      if (mode === 'convert') {
        setChecked(null); setOutput(null);
        const kind = value.kind === 'custom' ? value.custom.trim() : value.kind;
        if (!kind) throw new Error('활동 종류를 입력하세요.');
        const roster = await api.get<Row[]>(`${API}/workbook/roster?${new URLSearchParams({ date: value.date, region: value.region })}`);
        if (!serial.is(now)) return;
        const result = await convertNotice(value.text, value.date, kind, roster, districts.filter(row => row.regionCode === value.region));
        if (!serial.is(now)) return;
        setOutput(result); if (!result.errors.length) setChecked({ region: value.region, time: true, data: result.data });
      } else if (checked && mode === 'download') await api.download(API + '/export/clean.xlsx', `활동기록-${checked.data.date}.xlsx`, checked);
      else if (checked) { const response = await api.post<Row>(API + '/workbook/preview-text', checked); if (serial.is(now)) setPreview(response); }
    } catch (failure) { if (serial.is(now)) setError(mask(errorMessage(failure))); }
    if (serial.is(now)) setBusy(false);
  }
  const timed = output?.rows.filter(row => row.시작시간 && row.종료시간) ?? [], total = timed.reduce((sum, row) => sum + (clock(row.종료시간) - clock(row.시작시간) + 1440) % 1440, 0), list = (messages: string[]) => messages.slice(0, 20).map(mask).join(' · ') + (messages.length > 20 ? ` 외 ${messages.length - 20}건` : '');
  return <div className="daily-activity-work"><section className="panel daily-work-panel"><header className="daily-work-head"><h2>활동 기록 변환</h2><p className="muted">타임 제목과 구역/이름이 들어 있는 활동 공지를 붙여넣으세요.</p></header><form className="daily-work-body" aria-label="활동 기록 변환" onSubmit={event => { event.preventDefault(); if (!busy) void run('convert'); }}>
      <div className="daily-work-fields"><Field label="보고일 *"><DateInput required label="보고일" value={value.date} onChange={date => set({ date })} /></Field><Field label="활동 종류"><Select value={value.kind} onValue={kind => set({ kind })} options={kinds} /></Field>{value.kind === 'custom' && <Field label="활동 종류 직접 입력"><input type="text" maxLength={60} autoFocus value={value.custom} onChange={event => set({ custom: event.target.value })} /></Field>}{regions.length > 1 && <Field label="지역"><Select value={value.region} onValue={region => set({ region })} options={regions} /></Field>}</div>
      <Field label="활동 공지 원문"><textarea rows={10} maxLength={1000000} required spellCheck={false} placeholder={'1타임 활동 (12:30-16:00)/예시장소\n- 주관자: 예시활동자\n1구역/예시활동자(13:40-)'} value={value.text} onChange={event => set({ text: event.target.value })} /></Field>
      <div className="actions"><button type="submit" className="btn primary" disabled={busy}>변환 확인</button>{permission.export && <Button disabled={busy || !checked} onClick={() => void run('download')}>활동 기록 엑셀 저장</Button>}{canSave && <><Button onClick={() => setImporting(true)}>엑셀 가져오기</Button><Button disabled={busy || !checked} onClick={() => void run('preview')}>자료 반영 미리보기</Button></>}</div>
      <div aria-live="polite">{output && output.errors.length > 0 && <Notice kind="error">{list(output.errors)}</Notice>}{output && output.warnings.length > 0 && <Notice kind="warn">{list(output.warnings)}</Notice>}{error && <Notice kind="error">{error}</Notice>}</div>
      {output && output.rows.length > 0 && <section aria-label="활동 기록 양식 미리보기"><h3>활동 기록 양식 미리보기</h3><Grid id="활동 기록 양식 미리보기" columns={[{ key: '_타임', label: '타임' }, ...noticeHeaders.map(label => ({ key: label, label, render: (row: Row) => mask(row[label]) }))]} rows={output.rows} /><p className="muted">같은 사람도 타임별로 별도 행을 저장합니다. 시작·종료가 모두 있는 {timed.length}개 구간의 활동시간 합계는 {total.toLocaleString('ko-KR')}분입니다.</p></section>}{preview && <Review preview={preview} apply={apply} />}</form></section>
    <Analysis districts={districts} />{importing && <ActivityImport {...{ districts, regions }} onClose={() => setImporting(false)} />}</div>;
}
function ActivityImport({ districts, regions, onClose }: { districts: Row[]; regions: Region[]; onClose: () => void }) {
  const id = useId(), serial = useSerial(), [file, setFile] = useState<File | null>(null), [value, setValue] = useState({ date: todayInSeoul(), region: regions[0][0], district: '' }), [preview, setPreview] = useState<Row | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), apply = useApply(preview);
  const clear = () => { serial.next(); setBusy(false); setPreview(null); setError(''); }, set = (patch: Partial<typeof value>) => { clear(); setValue(previous => ({ ...previous, ...patch })); };
  async function submit(event: FormEvent) {
    event.preventDefault(); clear();
    if (!file || file.size > 15 * 1024 * 1024) return setError('15MB 이하의 활동 기록 엑셀을 선택하세요.');
    const now = serial.next(), body = new FormData(); body.append('file', file); body.append('date', value.date); body.append('region', value.region); body.append('district', value.district); body.append('sheets', '활동기록'); setBusy(true);
    try { const response = await api.post<Row>(API + '/workbook/preview', body); if (serial.is(now)) setPreview(response); } catch (failure) { if (serial.is(now)) setError(mask(errorMessage(failure))); }
    if (serial.is(now)) setBusy(false);
  }
  return <Dialog className="daily-activity-import-dialog" labelledBy={id} onClose={onClose}><header className="daily-work-head"><h2 id={id}>활동 기록 엑셀 가져오기</h2><Button look="small" onClick={onClose}>닫기</Button></header><div className="daily-work-body"><form aria-label="활동 기록 엑셀 가져오기" onSubmit={event => void submit(event)}><div className="filters"><Field label="활동 기록 엑셀"><input data-autofocus="" type="file" accept=".xlsx" required onChange={event => { const chosen = event.target.files?.[0] ?? null, day = chosen?.name.match(/\d{4}-\d{2}-\d{2}/)?.[0]; setFile(chosen); set(day ? { date: day } : {}); }} /></Field><Field label="보고일"><DateInput required label="보고일" value={value.date} onChange={date => set({ date })} /></Field><Field label="지역"><Select value={value.region} onValue={region => set({ region, district: '' })} options={regions} /></Field>
      <Field label="기본 구역"><Select value={value.district} onValue={district => set({ district })} options={[['', '활동자 명부에서 확인'], ...districts.filter(row => row.regionCode === value.region).map(row => [row.districtName, row.districtName] as const)]} /></Field></div><button type="submit" className="btn" disabled={busy}>활동 엑셀 미리보기</button></form><div aria-live="polite">{error && <Notice kind="error">{error}</Notice>}</div>{preview && <Review preview={preview} apply={apply} />}</div></Dialog>;
}

const dimensions = ['개인별', '지역별', '구역별', '반별', '시간대별', '일자별'], rankings = [['개인별', '인도자별 창출'], ['시간대별', '찾은 시간대별 창출'], ['구역별', '구역별 창출'], ['반별', '인도자 반별 창출']] as const;
const totals: Column<Row>[] = [['label', '구분'], ['workers', '활동자 수'], ['days', '활동일수'], ['activities', '기록 수'], ['minutes', '활동시간(분)'], ['findings', '최초 창출'], ['missingTime', '시간 미기록']].map(([key, label]) => key === 'minutes' ? { key, label, render: row => row.minutes ?? '미기록' } : { key, label });
const segments: Column<Row>[] = [{ key: 'day', label: '활동일' }, { key: 'district', label: '구역' }, { key: 'worker', label: '활동자' }, { key: 'start', label: '시작', render: row => row.start?.slice(0, 5) || '미기록' }, { key: 'end', label: '종료', render: row => row.end?.slice(0, 5) || '미기록' }, { key: 'minutes', label: '순활동(분)', render: row => row.minutes ?? '미기록' }];
function Analysis({ districts }: { districts: Row[] }) {
  const { permission } = useProgram(), url = useTabSearch(), serial = useSerial(), options = districts.map(row => [JSON.stringify([row.regionCode, row.districtCode]), `${row.regionName} / ${row.districtName}`] as const);
  const [value, setValue] = useViewState('daily', 'daily.analysis', { from: '', to: '', district: '', basis: dimensions[0] }), [routed, setRouted] = useState(() => { const pair = JSON.stringify([url.get('regionCode'), url.get('districtCode')]); return { ...(url.has('from') && { from: url.get('from')! }), ...(url.has('to') && { to: url.get('to')! }), ...(options.some(([key]) => key === pair) && { district: pair }) }; }), current = { ...value, ...routed };
  const [result, setResult] = useState<{ data: Row; query: string } | null>(null), [error, setError] = useState(''), [saveError, setSaveError] = useState(''), [busy, setBusy] = useState(false), [touched, setTouched] = useState(false);
  const set = (patch: Partial<typeof value>) => { setRouted({}); setValue({ ...current, ...patch }); if (!('basis' in patch)) { serial.next(); setBusy(false); setResult(null); setError(''); setTouched(true); } };
  async function submit(event: FormEvent) {
    event.preventDefault();
    const now = serial.next(), [regionCode, districtCode] = current.district ? JSON.parse(current.district) : ['', ''], query = queryString({ from: current.from, to: current.to, regionCode, districtCode });
    setBusy(true); setError('');
    try { const data = await api.get<Row>(API + '/analysis' + query); if (serial.is(now)) setResult({ data, query }); } catch (failure) { if (serial.is(now)) { setResult(null); setError(mask(errorMessage(failure))); } }
    if (serial.is(now)) setBusy(false);
  }
  async function save(dimension?: string) { setSaveError(''); const query = new URLSearchParams(result!.query); if (dimension) query.set('dimension', dimension); try { await api.download(`${API}/export/analysis.xlsx?${query}`, 'SMOA-활동전도분석.xlsx'); } catch (failure) { setSaveError(errorMessage(failure)); } }
  const data = result?.data;
  return <section className="panel daily-work-panel"><header className="daily-work-head"><h2>활동·찾기 창출 분석</h2></header><div className="daily-work-body"><form className="daily-work-analysis-filters" onSubmit={event => void submit(event)}><Field label="시작일"><DateInput label="시작일" value={current.from} max={current.to} onChange={from => set({ from })} /></Field><Field label="종료일"><DateInput label="종료일" value={current.to} min={current.from} onChange={to => set({ to })} /></Field><Field label="구역"><Select value={current.district} onValue={district => set({ district })} options={[['', '전체'], ...options]} /></Field><button type="submit" className="btn primary" disabled={busy}>분석 조회</button></form>
    <div aria-live="polite" aria-busy={busy}>{error ? <Notice kind="error">{error}</Notice> : !data ? <p className="muted">{busy ? '분석 자료를 조회하는 중입니다.' : touched ? '분석 조회를 누르세요.' : '기간과 구역을 정하고 분석 조회를 누르세요.'}</p> : <><section className="panel daily-work-panel"><header className="daily-work-head daily-work-flex"><h3>기준별 활동·전도 분석</h3><Select aria-label="집계 기준" value={current.basis} onValue={basis => set({ basis })} options={dimensions} /></header><div className="daily-work-body">{permission.export && <div className="actions"><Button onClick={() => void save(current.basis)}>현재 집계 엑셀</Button><Button onClick={() => void save()}>전체 기준·상세 엑셀</Button></div>}{saveError && <Notice kind="error">{saveError}</Notice>}<p className="muted">시간대별 활동자는 해당 시간에 활동 구간이 걸친 고유 인원입니다.</p><Grid key={current.basis} id="기준별 활동·전도 분석" columns={totals} rows={data.groups[current.basis]} /></div></section>
      <Notice>최초 창출 {data.findings}건 · 활동 구간 {data.activityCount}건. 최초 창출은 찾은 날짜 기준으로 대상자당 한 번 집계합니다.</Notice><h3>활동자별 활동</h3><Grid id="활동자별 활동" columns={totals} rows={data.workerTotals.filter((row: Row) => row.activities > 0)} />
      <div className="daily-work-analysis-grid">{rankings.map(([key, title]) => <section key={key}><h3>{title}</h3><Grid id={title} columns={[{ key: 'label', label: '구분' }, { key: 'findings', label: '최초 창출(건)' }]} rows={(key === '개인별' ? data.workerTotals : key === '반별' ? data.classFindings : data.groups[key]).filter((row: Row) => row.findings > 0).sort((a: Row, b: Row) => b.findings - a.findings)} /></section>)}</div>
      <h3>활동 구간</h3><Grid id="활동 구간" columns={segments} rows={data.segments} />{data.activityCount > data.segments.length && <p className="muted">활동 구간 상세의 앞 500건을 표시합니다.</p>}</>}</div></div></section>;
}
