import { parseActivityOrder } from '@daily/daily-area-collect.js';
import { describeLayouts, parseLayout } from '@daily/daily-area-slash-layouts.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, Notice, Select } from '../../components/ui/basic';
import { useMe } from '../../hooks/useSession';
import type { Row } from '../../types/common';
import { Section, TextFile } from './parts';

export const SETTINGS = '/api/programs/daily/workbook/settings';
const orderText = (order: Row[]) => order.map(({ part, district, className, name }) => [part, district, className].some(Boolean) ? [part, district, className, name].join('\t') : name).join('\n');

/** 활동자 순서·제외 목록·단계별 입력 형식. 저장된 값만 변환에 쓴다. */
export function ConversionSettings({ saved, onSaved }: { saved: Row; onSaved: (saved: Row) => void }) {
  const me = useMe(), info = describeLayouts(saved.layouts), stored = orderText(saved.order), [order, setOrder] = useState(stored), [stage, setStage] = useState('찾B'), [drafts, setDrafts] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [error, setError] = useState({ where: '', text: '' });
  const base = info.layouts[stage] || info.defaults[stage], format = drafts[stage] ?? base, locked = busy || !saved.writable, fail = (where: string, text: string) => setError({ where, text });
  async function save(where: 'order' | 'format', build: () => Row, done: (saved: Row) => void) {
    if (busy) return;
    setBusy(true); fail('', '');
    try { const next = await api.write<Row>('PUT', SETTINGS, { layouts: saved.layouts, order: saved.order, revision: saved.revision, ...build() }); onSaved(next); done(next); } catch (failure) { fail(where, errorMessage(failure)); }
    setBusy(false);
  }
  const saveOrder = (build: () => Row[]) => void save('order', () => ({ order: build() }), next => setOrder(orderText(next.order)));
  const saveFormat = (reset: boolean) => void save('format', () => { const layouts = { ...saved.layouts }; if (reset) delete layouts[stage]; else layouts[stage] = parseLayout(format); return { layouts }; }, () => setDrafts(({ [stage]: _done, ...rest }) => rest));
  const status = (where: string, text: string) => <span className="muted" role="status">{error.where === where ? <Notice kind="error">{error.text}</Notice> : text}</span>;
  return <><Section title="활동자 순서">{me.dataScope.type === 'ALL' || saved.writable ? <><Field label="순서 목록" hint="부, 구역, 반, 이름이 있는 표를 원하는 순서대로 붙여넣으세요. 목록에 없는 활동자는 활동자 시트의 끝에 추가됩니다."><textarea rows={6} maxLength={500000} spellCheck={false} readOnly={!saved.writable} value={order} onChange={event => setOrder(event.target.value)} /></Field>
      {saved.writable && <Field label="순서 텍스트 파일 불러오기"><TextFile label="순서 텍스트 파일 불러오기" max={500000} onText={setOrder} onError={text => fail('order', text)} /></Field>}<div className="daily-wb-row">{saved.writable && <><Button look="primary" disabled={locked || order === stored} onClick={() => saveOrder(() => parseActivityOrder(order))}>순서 저장</Button><Button disabled={locked || !order} onClick={() => saveOrder(() => [])}>기본 순서</Button></>}{status('order', order !== stored ? '순서 저장을 누르면 반영됩니다.' : saved.order.length ? saved.order.length + '명 저장됨' : '기본 순서 사용 중')}</div></>
      : <p>전체 명부 조회 권한이 필요합니다. 저장된 순서는 변환할 때 적용됩니다.</p>}</Section>
    <RosterRules onSaved={() => onSaved({ ...saved })} />
    <Section title="단계별 / 입력 형식"><p>일보에 적는 순서대로 항목을 /로 구분하세요. 날짜와 대상자명은 필수입니다. 구분 항목을 넣으면 각 행의 신규·유지·탈락을 읽습니다. 빈 값은 구분자 사이를 비워 두세요. 노방 외 행의 찾기장소와 찾기시간에는 -를 쓸 수 있습니다.</p>
      <Field label="단계"><Select disabled={busy} value={stage} onValue={setStage} options={info.stages} /></Field><dl><dt>현재 적용 형식</dt><dd><code>{base}</code></dd></dl><Field label="입력 형식" hint={'사용할 수 있는 항목 ' + info.fields.join(' · ')}><textarea rows={3} maxLength={600} spellCheck={false} readOnly={!saved.writable} value={format} onChange={event => setDrafts({ ...drafts, [stage]: event.target.value })} /></Field>
      <div className="daily-wb-row">{saved.writable && <><Button look="primary" disabled={locked || format === base || !format.trim()} onClick={() => saveFormat(false)}>형식 저장</Button><Button disabled={locked || !info.layouts[stage] && format === base} onClick={() => saveFormat(true)}>기본 형식 복원</Button></>}{status('format', format !== base ? '형식 저장을 누르면 적용됩니다.' : info.layouts[stage] ? '사용자 지정 형식 적용 중' : '기본 형식 적용 중')}</div></Section></>;
}

const RULES = '/api/programs/regionalActivity/data/roster-rules', rules = [['excludedText', '제외 목록', '구역|이름'], ['aliasesText', '이름 통합 목록', '구역|이전 이름|현재 이름']] as const;
function RosterRules({ onSaved }: { onSaved: () => void }) {
  const me = useMe(), client = useQueryClient(), permission = me.permissions.regionalActivity, allowed = me.dataScope.type === 'ALL' && permission?.access && permission.read, [open, setOpen] = useState(false), queryKey = ['daily-roster-rules'], query = useQuery({ queryKey, enabled: !!allowed && open, staleTime: 0, queryFn: ({ signal }) => api.get<Row>(RULES, { signal }) });
  const [drafts, setDrafts] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [error, setError] = useState(''), saved = query.isFetching || query.isError ? undefined : query.data, value = (key: string): string => drafts[key] ?? saved?.[key] ?? '', dirty = rules.some(([key]) => value(key) !== (saved?.[key] || '')), counts = rules.map(([key]) => String(saved?.[key] || '').split(/\r?\n/).filter(line => line.trim()).length);
  async function save() { setBusy(true); setError(''); try { client.setQueryData(queryKey, await api.write('PUT', RULES, { revision: saved!.revision, ...Object.fromEntries(rules.map(([key]) => [key, value(key)])) })); setDrafts({}); onSaved(); } catch (failure) { setError(errorMessage(failure)); } setBusy(false); }
  return <Section title="활동자 제외·이름 통합" onToggle={setOpen}>{!allowed ? <p>전체 구역의 지역활동기록 조회 권한이 필요합니다.</p> : query.error ? <><Notice kind="error">{errorMessage(query.error)}</Notice><Button look="small" onClick={() => void query.refetch()}>다시 조회</Button></> : saved && <><p>현재 자료실의 일보 변환과 지역활동기록에 적용됩니다. 규칙을 지우려면 해당 줄을 제거한 뒤 저장하세요.</p>
    <div className="daily-wb-fields">{rules.map(([key, label, format]) => <div key={key}><Field label={label} hint={`한 줄에 ${format} 형식으로 붙여넣으세요.`}><textarea rows={4} maxLength={20000} spellCheck={false} readOnly={!saved.writable} value={value(key)} onChange={event => setDrafts({ ...drafts, [key]: event.target.value })} /></Field>{saved.writable && <Field label={label + ' 파일 불러오기'}><TextFile label={label + ' 파일 불러오기'} max={20000} onText={text => setDrafts(previous => ({ ...previous, [key]: text }))} onError={setError} /></Field>}</div>)}</div>
    <div className="daily-wb-row">{saved.writable && <Button look="primary" disabled={busy || !dirty} onClick={() => void save()}>활동자 설정 저장</Button>}<span className="muted" role="status">{error ? <Notice kind="error">{error}</Notice> : dirty ? '활동자 설정 저장을 누르면 반영됩니다.' : counts.some(Boolean) ? `제외 ${counts[0]}명 · 이름 통합 ${counts[1]}건 저장됨` : '저장된 제외·이름 통합 규칙이 없습니다.'}</span></div></>}</Section>;
}
