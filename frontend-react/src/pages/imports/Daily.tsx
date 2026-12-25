import '@legacy-css/desktop-imports.css';
import { districtTitle, parse } from '@daily/daily-area-report.js';
import { useState, type FormEvent } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { api, errorMessage } from '../../api/client';
import { Page } from '../../components/layout/Page';
import { PageActions } from '../../components/ui/PageActions';
import { Button, Field, Notice, Select } from '../../components/ui/basic';
import { useBoot } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import type { Row } from '../../types/common';
import { ActivityWork } from './ActivityWork';
import { convertReports, districtKey, mask, type Request } from './convert';
import { ConversionSettings, SETTINGS } from './ConversionSettings';
import { ImportDialog } from './ImportDialog';
import { API, attach, CumulativeSelection, Grid, PairLinks, paired, Review, savePair, TextFile, useApply, useSerial, type Cumulative, type PairFile } from './parts';
import { TemplateDialog } from './Reports';

const MAX = 1_000_000;
/** 일보 변환. 구역 일보와 활동 공지를 브라우저에서 바꾸고, 엑셀 저장과 반영만 서버에 요청한다. */
export default function Daily() {
  const { permission } = useProgram(), districts = useBoot<Row[]>(API + '/options'), [template, setTemplate] = useState(false), regions = [...new Map(districts.map(row => [row.regionCode as string, row.regionName as string]))];
  return <Page>{permission.export && <PageActions><Button look="primary" onClick={() => setTemplate(true)}>활동·찾기 빈 양식</Button></PageActions>}{districts.length ? <><Conversion districts={districts} regions={regions} /><ActivityWork districts={districts} regions={regions} /></> : <Notice>조회 가능한 구역이 없습니다.</Notice>}{template && <TemplateDialog onClose={() => setTemplate(false)} />}</Page>;
}

interface Result { out: ReturnType<typeof convertReports>; request: Request }
function Conversion({ districts, regions }: { districts: Row[]; regions: (readonly [string, string])[] }) {
  const { permission } = useProgram(), url = useTabSearch(), canImport = permission.write || permission.export, [importing, setImporting] = useState(() => canImport && url.get('import') === 'clean'), loaded = useBoot<Row>(SETTINGS), [settings, setSettings] = useState(loaded), serial = useSerial();
  const [mode, setMode] = useState<'all' | 'districts'>('all'), [year, setYear] = useState(todayInSeoul().slice(0, 4)), [region, setRegion] = useState(''), [text, setText] = useState(''), [parts, setParts] = useState<Record<string, string>>({}), [cumulative, setCumulative] = useState<Cumulative>({ base: null, fresh: false, password: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<Result | null>(null), [pair, setPair] = useState<PairFile[] | null>(null), [started, setStarted] = useState(''), [preview, setPreview] = useState<Row | null>(null), [previewing, setPreviewing] = useState(false), apply = useApply(preview);
  const names = [...new Set(districts.filter(row => !region || row.regionCode === region).map(row => row.districtName as string))], invalidate = () => { serial.next(); setError(''); setResult(null); setPair(null); setStarted(''); setPreview(null); setPreviewing(false); };
  /** 입력을 고치면 앞선 변환 결과를 지운다. */
  const change = (run: () => void) => { run(); invalidate(); };
  function source() {
    if (mode === 'all') return text.trim();
    return names.flatMap(name => {
      const entry = (parts[name] ?? '').trim(), titles = entry.split(/\r\n?|\n/u).map(districtTitle).filter(Boolean);
      if (!entry) return [];
      if (titles.length > 1) throw new Error(name + ' 칸에 일보 제목이 여러 개 있습니다. 전체 붙여넣기 방식을 이용하세요.');
      if (titles.length && districtKey(titles[0]) !== districtKey(name)) throw new Error(`${name} 칸에 ${titles[0]} 일보가 들어 있습니다.`);
      return [titles.length ? entry : `<${name} 일일보고>\n${entry}`];
    }).join('\n\n');
  }
  function scopeOf(reports: Row[]) {
    const valid = regions.map(([code]) => code).filter(code => (!region || code === region) && reports.every(report => districts.some(row => row.regionCode === code && districtKey(row.districtName) === districtKey(report.district))));
    if (!valid.length) throw new Error('명부의 구역명과 원문의 구역을 확인하세요.');
    if (valid.length > 1) throw new Error('같은 이름의 구역이 여러 지역에 있습니다. 지역을 선택하세요.');
    return districts.filter(row => row.regionCode === valid[0]);
  }
  async function run(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    invalidate(); const now = serial.next(); setBusy(true);
    try {
      const { reports, warnings } = parse(source(), Number(year), { slashLayouts: settings.layouts, preserveGospelStages: true });
      if (!reports.length) throw new Error(warnings[0] || '구역 제목과 보고일이 있는 원문을 입력하세요.');
      if (new Set(reports.map(report => report.date)).size !== 1) throw new Error('한 번에 같은 보고일의 원문을 입력하세요.');
      const scoped = scopeOf(reports), matched = reports.map(report => { const found = scoped.filter(row => districtKey(row.districtName) === districtKey(report.district)); if (found.length !== 1) throw new Error('명부에서 구역을 한 곳으로 확인할 수 없습니다.'); report.district = found[0].districtName; return found[0]; });
      const date: string = reports[0].date, regionCode: string = scoped[0].regionCode, targetNames = [...new Set(reports.flatMap(report => report.changes.map((item: Row) => item.name)))];
      const [context, order] = await Promise.all([api.post<Row>(API + '/workbook/context', { region: regionCode, date, districts: [...new Set(matched.map(row => row.districtCode))], targetNames }), !settings.hasOrder || settings.order.length ? settings.order as Row[] : api.get<Row[]>(`${SETTINGS}/order?${new URLSearchParams({ region: regionCode, date })}`)]);
      if (!serial.is(now)) return;
      const out = convertReports({ reports, warnings }, scoped, matched[0], context, order), request: Request = { region: regionCode, time: false, data: { date: out.date, rows: out.rows, summary: out.summary, activityDistricts: out.activityDistricts } };
      setResult({ out, request });
      if (permission.export) {
        if (paired(cumulative)) { const body = new FormData(); body.append('report', new Blob([JSON.stringify(request)], { type: 'application/json' })); const files = await savePair('cumulative', attach(body, cumulative), out.date); if (serial.is(now)) setPair(files); }
        else { const name = `일보분석-${out.date}.xlsx`; await api.download(API + '/export/clean.xlsx', name, request); if (serial.is(now)) setStarted(name); }
      }
    } catch (failure) { if (serial.is(now)) setError(mask(errorMessage(failure))); } finally { setBusy(false); }
  }
  async function stage() { setPreviewing(true); setPreview(null); setError(''); const now = serial.next(); try { const response = await api.post<Row>(API + '/workbook/preview-text', result!.request); if (serial.is(now)) setPreview(response); } catch (failure) { if (serial.is(now)) setError(mask(errorMessage(failure))); } if (serial.is(now)) setPreviewing(false); }
  return <><section className="panel daily-conversion-panel"><header className="daily-wb-head"><div><h2>구역 일보 통합 변환</h2><p>활동자, 찾기, 업데이트, 활동자보고를 한 엑셀에 만듭니다.</p></div>{canImport && <Button icon="upload" onClick={() => setImporting(true)}>일보 정리본 가져오기</Button>}</header>
    <form className="daily-conversion-form daily-wb-stack" onSubmit={event => void run(event)}><div className="daily-wb-modes" role="group" aria-label="일보 입력 방식">{([['all', '일보 전체 붙여넣기'], ['districts', '구역별로 입력']] as const).map(([key, label]) => <Button key={key} aria-pressed={mode === key} onClick={() => { if (mode !== key) change(() => setMode(key)); }}>{label}</Button>)}</div>
      <div className="daily-wb-fields"><Field label="보고 연도"><input type="number" min={1900} max={9999} required value={year} onChange={event => change(() => setYear(event.target.value))} /></Field><Field label="지역"><Select value={region} onValue={next => change(() => setRegion(next))} options={[['', '명부에서 자동 확인'], ...regions]} /></Field></div><ConversionSettings saved={settings} onSaved={next => change(() => setSettings(next))} />
      {mode === 'all' ? <div className="daily-wb-stack"><Field label="일보 원문"><textarea rows={12} maxLength={MAX} spellCheck={false} placeholder="<1구역 일일보고>부터 마지막 구역까지 이어서 붙여넣으세요." value={text} onChange={event => change(() => setText(event.target.value))} /></Field><Field label="텍스트 파일 불러오기"><TextFile label="텍스트 파일 불러오기" max={MAX} onText={next => change(() => setText(next))} onError={setError} /></Field></div>
        : <div className="daily-wb-stack"><p className="muted">입력한 구역만 변환합니다.</p><div className="daily-wb-districts">{names.map(name => <div key={name}><Field label={name + ' 일보원문'}><textarea rows={5} maxLength={MAX} spellCheck={false} value={parts[name] ?? ''} onChange={event => change(() => setParts({ ...parts, [name]: event.target.value }))} /></Field><TextFile label={name + ' 일보 텍스트 파일 불러오기'} max={MAX} onText={next => change(() => setParts(previous => ({ ...previous, [name]: next })))} onError={setError} /></div>)}</div></div>}
      {permission.export && <CumulativeSelection value={cumulative} onChange={next => change(() => setCumulative(next))} />}<div><button type="submit" className="btn primary" disabled={busy}>{permission.export ? paired(cumulative) ? '일보·누적 엑셀 저장' : '변환 후 엑셀 저장' : '변환 미리보기'}</button></div>
      <div aria-live="polite">{error && <Notice kind="error">{error}</Notice>}</div>{pair && <PairLinks files={pair} />}{started && <Notice kind="success">{started} 다운로드를 시작했습니다.</Notice>}{result && <ResultView {...result} onPreview={permission.write ? () => void stage() : undefined} busy={previewing} />}{preview && result && <div><Review preview={preview} date={result.out.date} apply={apply} /></div>}</form></section>
    {importing && <ImportDialog districts={districts} regions={regions} onClose={() => setImporting(false)} />}</>;
}
function ResultView({ out, onPreview, busy }: Result & { onPreview?: () => void; busy: boolean }) {
  const of = (sheet: string) => out.rows.filter(row => row.sheet === sheet);
  return <div className="daily-wb-stack"><p className="daily-wb-note">{out.date} · 활동자 {out.activeCount}명 · 명부 {of('활동자').length}명 · 찾기 {of('찾기').length}건 · 업데이트 {of('업데이트').length}건</p>{out.warnings.length > 0 && <details open className="daily-wb-note"><summary>확인할 일보 항목 {out.warnings.length}건</summary><ul>{out.warnings.slice(0, 150).map((warning, index) => <li key={index}>{mask(warning)}</li>)}</ul></details>}
    <details className="daily-wb-note daily-wb-settings"><summary>정리본 미리보기</summary>{['활동자', '찾기', '업데이트'].map(sheet => { const items = of(sheet), keys = sheet === '활동자' ? ['구역', '반', '이름', '활동여부'] : ['단계', '대상자', '인도자', '찾B', '탈락', '탈락사유']; return <details key={sheet}><summary>{sheet} {items.length}건</summary><Grid id={'정리본 ' + sheet} columns={keys.map(key => ({ key, label: key, render: row => mask(row.values[key]) }))} rows={items.slice(0, 200)} /></details>; })}{out.summary && <details><summary>활동자보고</summary><pre className="daily-wb-report">{out.summary.map(mask).join('\n\n')}</pre></details>}</details>
    {onPreview && <div><Button disabled={busy} onClick={onPreview}>자료 반영 미리보기</Button></div>}</div>;
}
