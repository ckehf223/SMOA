import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useCurrentItem, useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { DistrictRef } from '../../types/auth';
import type { Row } from '../../types/common';
import { Button, Field, LoadError, Notice, Select } from '../ui/basic';
import { DateInput } from '../ui/DateInput';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { MemberPicker } from '../ui/MemberPicker';
import { Editor, formValues } from './Editor';
import { FormDate } from './FormDate';
import { codeOptions, Milestones, milestones, TargetInformation } from './TargetFields';

const isoDay = (value: unknown) => String(value || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
interface Props { date?: string; initial?: Partial<DistrictRef>; id?: string; onClose: () => void; onSaved: () => void }

/** 대상자 관리와 전도일보가 같은 사람 정보를 저장한다. 권한은 열려 있는 메뉴의 것을 쓴다. */
export function TargetEditor({ date = todayInSeoul(), initial, id, onClose, onSaved }: Props) {
  const { programId } = useProgram(), root = `/api/programs/${programId}/target-editor`, [scope, setScope] = useState<DistrictRef>({ regionCode: initial?.regionCode || '', districtCode: initial?.districtCode || '' });
  const params = queryString({ date, ...scope }), options = useReport<Row>(root + '/options' + params, { refreshOnOpen: true }), person = useCurrentItem<Row>(id && scope.districtCode ? `${root}/items/${encodeURIComponent(id)}${params}` : null), first = options.data?.districts?.[0] as DistrictRef | undefined;
  useEffect(() => { if (!scope.districtCode && first) setScope({ regionCode: first.regionCode, districtCode: first.districtCode }); }, [first, scope.districtCode]);
  const failed = options.error && !options.data ? options : person.error && !person.data ? person : null, empty = options.data && !scope.districtCode && !first;
  if (options.data && scope.districtCode && (!id || person.data)) return <TargetForm {...{ date, id, root, scope, setScope, onClose, onSaved }} options={options.data} rosterReady={!options.stale && !options.fetching} rosterError={options.stale ? options.error : null} person={id ? person.data! : {}} />;
  return <Dialog className="panel business-editor" label="대상자 입력" onClose={onClose}>{failed ? <LoadError error={failed.error} retry={failed.reload} /> : <Notice kind={empty ? 'warn' : 'info'}>{empty ? '대상자를 등록할 구역이 없습니다.' : '대상자 입력 항목을 불러오는 중입니다.'}</Notice>}<div className="actions"><Button onClick={onClose}>닫기</Button></div></Dialog>;
}

function TargetForm({ date, id, root, scope, setScope, options, person, rosterReady, rosterError, onClose, onSaved }: Props & { date: string; root: string; scope: DistrictRef; setScope: (scope: DistrictRef) => void; options: Row; person: Row; rosterReady: boolean; rosterError: unknown }) {
  const { programId } = useProgram(), daily = programId === 'dailyEvangelism', [requestId] = useState(() => daily && !id ? crypto.randomUUID() : null), originalFail = isoDay(person.failDate), originalStage: string = person.stageCode || options.stages[0]?.code || '';
  const [stage, setStage] = useState(originalStage), [dropped, setDropped] = useState(!!originalFail), [worker, setWorker] = useState({ id: String(person.employeeId || ''), name: (person.employeeName || '') as string }), [picking, setPicking] = useState(false), [found, setFound] = useState<string>(id ? person.findDate || '' : date), districts: Row[] = options.districts;
  const members = (rosterReady ? options.members as Row[] : []).map(row => ({ id: String(row.id ?? row.code), name: row.name as string, detail: row.className as string | undefined, group: '인도자' })), chosen = members.find(row => row.id === worker.id), required = !id;
  async function save(form: HTMLFormElement) {
    if (!rosterReady) throw new Error('구역 명부를 불러온 뒤 저장해 주세요.');
    if (required && !worker.id) throw new Error('인도자를 선택해 주세요.');
    if (originalFail && !dropped) throw new Error('탈락한 건은 복귀할 수 없습니다. 새 건으로 등록해 주세요.');
    const body: Row = { ...formValues(form), ...scope, date, stageCode: stage, employeeId: worker.id, revision: person.revision, ...(requestId ? { requestId } : {}) };
    for (const key of [...milestones.map(([key]) => key), 'dropReason', ...(id ? ['phone'] : [])]) if ((body[key] || '') === (person[key] || '')) delete body[key];
    if (!body.stageApplyDate) delete body.stageApplyDate;
    if ((body.failDate || '') === originalFail) delete body.failDate;
    await (id ? api.write('PUT', `${root}/items/${encodeURIComponent(id)}`, body) : api.write('POST', root + '/items', body));
  }
  return <Editor framed title={id ? '대상자 수정' : '대상자 등록'} submitText={daily ? '일보에 임시 저장' : '저장'} onSave={save} onClose={onClose} onSaved={onSaved}>
    {daily && <p className="target-editor-full muted">구역 일보 확정 시 대상자 관리에 반영됩니다. 이 일보의 변경 되돌리기는 해당 대상자의 미확정 변경 전체를 취소합니다.</p>}
    {!daily && id && <p className="target-editor-full muted">저장하면 수정 가능한 전도일보에서 이 대상자의 기존 임시 변경을 취소하고 지금 저장한 정보를 사용합니다.</p>}
    <Field label={id && !person.findDate ? '찾은 날짜 · 원본 미기록' : '찾은 날짜 *'}><DateInput name="findDate" label="찾은 날짜" value={found} max={date} required={!id || !!person.findDate} readOnly={daily && !!id} onChange={setFound} /></Field><TargetInformation person={person} options={options} maskedPhone={!daily && !!id} />
    <div className="target-editor-assignment"><div className="field" role="group" aria-label="인도자"><span className="field-label">{required ? '인도자 *' : '인도자'}</span><Button className="target-editor-member-button" aria-haspopup="dialog" disabled={!rosterReady} onClick={() => setPicking(true)}><span>{chosen?.name || (worker.id && worker.name) || '미입력'}</span><Icon name="search" /></Button></div>
      {!daily && !id && districts.length > 1 && <Field label="구역"><Select value={districtKey(scope)} options={districts.map(row => [districtKey(row as DistrictRef), [row.regionName, row.name].filter(Boolean).join(' / ')] as const)} onValue={key => { setWorker({ id: '', name: '' }); setScope(splitDistrict(key)); }} /></Field>}{!!rosterError && <Notice kind="error">구역 명부를 불러오지 못했습니다. 구역을 다시 선택해 주세요.</Notice>}</div>
    <Field label="단계 *"><Select value={stage} required disabled={!!originalFail} options={codeOptions(options.stages, originalStage)} onValue={setStage} /></Field>{stage !== originalStage && <Field label="단계 상신일" hint="비우면 기준일을 사용합니다."><FormDate name="stageApplyDate" label="단계 상신일" initial={daily ? date : ''} max={date} readOnly={daily} /></Field>}
    <Milestones person={person} limits={key => daily ? { min: date, max: date, readOnly: !!person[key] && person[key] !== date } : {}} />
    <Field label="탈락 사유"><input name="dropReason" maxLength={255} defaultValue={person.dropReason || ''} /></Field><Field label="교사"><input name="teacher" maxLength={100} defaultValue={person.teacher || ''} /></Field>
    <Field label="탈락 여부 *"><Select value={dropped ? 'dropped' : 'active'} disabled={!!originalFail} options={[['active', '아니오 · 진행'], ['dropped', '예 · 탈락']]} onValue={value => setDropped(value === 'dropped')} /></Field>{dropped && <Field label="탈락일자 *"><FormDate name="failDate" label="탈락일자" initial={originalFail || (daily ? date : '')} max={date} readOnly={daily} required /></Field>}
    <div className="target-editor-full"><Field label="메모"><textarea name="notes" maxLength={250} rows={2} defaultValue={person.notes || ''} /></Field></div>
    {picking && <MemberPicker queryKey={['target-editor', programId, date, districtKey(scope)]} load={async () => members} selected={worker.id} current={worker.id && !chosen ? { id: worker.id, name: worker.name || worker.id, group: '인도자' } : undefined} emptyLabel={required || person.employeeId ? '' : '미입력'} onSelect={member => setWorker({ id: member.id, name: member.name })} onClose={() => setPicking(false)} />}</Editor>;
}
