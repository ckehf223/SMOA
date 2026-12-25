import { useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, errorMessage } from '../../api/client';
import { READ_ONLY_CODE } from '../../api/readonly';
import { Button, Field, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import type { Row } from '../../types/common';
import { API, attach, CumulativeSelection, PairLinks, Review, savePair, useApply, useSerial, type Cumulative, type PairFile } from './parts';

const sheetsOf = ['활동자', '찾기', '업데이트'];
/** 일보 정리본 엑셀 가져오기. 파일 확인·미리보기·반영은 서버가 하며, 조회 전용 환경에서는 조건 화면까지만 열린다. */
export function ImportDialog({ districts, regions, onClose }: { districts: Row[]; regions: (readonly [string, string])[]; onClose: () => void }) {
  const { permission } = useProgram(), id = useId(), picker = useRef<HTMLInputElement>(null), inspecting = useSerial(), request = useSerial(), [file, setFile] = useState<File | null>(null), [sheets, setSheets] = useState<string[]>([]), [checked, setChecked] = useState<string[]>([]), [value, setValue] = useState({ date: todayInSeoul(), region: regions[0][0], district: '' });
  const [message, setMessage] = useState<{ kind: 'info' | 'error' | 'warn'; text: string } | null>(null), [preview, setPreview] = useState<Row | null>(null), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false), [base, setBase] = useState<Cumulative>({ base: null, fresh: true, password: '' }), [pair, setPair] = useState<PairFile[] | null>(null), apply = useApply(preview), ready = !!file && !!value.date && checked.length > 0, touched = useRef(false);
  useEffect(() => { if (permission.write || permission.export) picker.current?.click(); }, [permission]);
  function invalidate() { request.next(); setMessage(null); setPreview(null); setPair(null); setBusy(false); }
  const set = (patch: Partial<typeof value>) => { if (patch.date) touched.current = true; setValue(previous => ({ ...previous, ...patch })); invalidate(); };
  async function inspect(chosen: File) {
    const serial = inspecting.next(); touched.current = false; invalidate(); setFile(chosen); setSheets([]); setChecked([]); setMessage({ kind: 'info', text: '정리본의 보고일과 시트를 확인하고 있습니다.' });
    const show = (list: string[]) => { setSheets(list); setChecked(list); };
    try {
      if (chosen.size > 15 * 1024 * 1024) throw new Error('15MB 이하의 일보 정리본을 선택하세요.');
      const body = new FormData(); body.append('file', chosen);
      const info = await api.post<Row>(API + '/workbook/inspect', body);
      if (!inspecting.is(serial)) return;
      if (!touched.current && (info.date || info.monthDay)) setValue(previous => ({ ...previous, date: info.date || (previous.date || todayInSeoul()).slice(0, 4) + '-' + info.monthDay }));
      setMessage(info.date ? null : { kind: 'info', text: info.monthDay ? '활동자보고에서 월·일을 읽었습니다. 보고 연도를 확인하세요.' : '보고일을 확인해 주세요.' }); show(sheetsOf.filter(sheet => info.sheets.includes(sheet)));
    } catch (error) {
      if (!inspecting.is(serial)) return;
      if (error instanceof ApiError && error.code === READ_ONLY_CODE) { show(sheetsOf); setMessage({ kind: 'warn', text: '조회 전용 환경이라 파일을 서버로 보내지 않았습니다. 아래 조건은 화면 확인용입니다.' }); } else { setFile(null); setMessage({ kind: 'error', text: errorMessage(error) }); }
    }
  }
  function form(key: string) { const body = new FormData(); body.append(key, file!); body.append('date', value.date); body.append('region', value.region); body.append('district', value.district); checked.forEach(sheet => body.append('sheets', sheet)); return body; }
  async function run(work: (serial: number) => Promise<void>, wait: (on: boolean) => void) { invalidate(); const serial = request.next(); wait(true); try { await work(serial); } catch (error) { if (request.is(serial)) setMessage({ kind: 'error', text: errorMessage(error) }); } wait(false); }
  return <Dialog className="daily-wb-dialog" labelledBy={id} onClose={onClose}><header><div><h2 id={id}>일보 정리본 가져오기</h2><p className="muted">{file?.name}</p></div><Button onClick={() => picker.current?.click()}>정리본 엑셀 선택</Button><input ref={picker} type="file" accept=".xlsx" hidden aria-label="정리본 엑셀" onChange={event => { const chosen = event.target.files?.[0]; event.target.value = ''; if (chosen) void inspect(chosen); }} /></header>
    <div className="daily-wb-dialog-body daily-wb-stack"><fieldset className="daily-wb-stack"><legend>가져오기 조건</legend><div className="daily-wb-fields"><Field label="보고일"><DateInput required label="보고일" value={value.date} onChange={date => set({ date })} /></Field><Field label="지역"><Select value={value.region} onValue={region => set({ region, district: '' })} options={regions} /></Field><Field label="기본 구역"><Select value={value.district} onValue={district => set({ district })} options={[['', '파일의 구역 사용'], ...districts.filter(row => row.regionCode === value.region).map(row => [row.districtName, row.districtName] as const)]} /></Field></div>
        <div className="daily-wb-checks" role="group" aria-label="가져올 시트">{sheets.map(sheet => <label key={sheet}><input type="checkbox" checked={checked.includes(sheet)} onChange={event => { setChecked(event.target.checked ? sheetsOf.filter(item => item === sheet || checked.includes(item)) : checked.filter(item => item !== sheet)); invalidate(); }} />{sheet}</label>)}</div></fieldset>
      {permission.write && <div><Button disabled={!ready || busy} onClick={() => void run(async serial => { const response = await api.post<Row>(API + '/workbook/preview', form('file')); if (request.is(serial)) setPreview(response); }, setBusy)}>미리보기</Button></div>}<div aria-live="polite">{message && <Notice kind={message.kind}>{message.text}</Notice>}</div><div className="daily-wb-stack" aria-live="polite">{preview && <Review preview={preview} date={value.date} apply={apply} hideApply />}</div>
      {permission.export && <details className="daily-wb-note daily-wb-settings"><summary>일보·누적 엑셀 저장</summary><div className="daily-wb-stack"><CumulativeSelection defaultFresh value={base} onChange={next => { setBase(next); setPair(null); }} /><div><Button disabled={!ready || saving} onClick={() => void run(async serial => { const files = await savePair('from-clean', attach(form('clean'), base), value.date); if (request.is(serial)) setPair(files); }, setSaving)}>일보·누적 엑셀 저장</Button></div>{pair && <PairLinks files={pair} />}</div></details>}</div>
    <footer className="daily-wb-row"><Button onClick={onClose}>닫기</Button>{permission.write && <Button look="primary" disabled={!apply.ready} onClick={() => void apply.run()}>{apply.label}</Button>}</footer></Dialog>;
}
