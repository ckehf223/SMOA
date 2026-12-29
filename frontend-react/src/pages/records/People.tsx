import { useState } from 'react';
import { api } from '../../api/client';
import { ActionButton } from '../../components/form/Editor';
import { TargetEditor } from '../../components/form/TargetEditor';
import { Page } from '../../components/layout/Page';
import { ExportButton, column } from '../../components/report/Report';
import { Badge, Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { useBoot, useCalendar, useCurrentItem } from '../../hooks/useData';
import { markTargetsChanged, targetsChangedAt } from '../../lib/targetChanges';
import { useFilters } from '../../hooks/useFilters';
import { useServerList } from '../../hooks/useServerList';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { DetailGrid, districtLabeler, districtOptions, PeriodBar, RecordDialog, RecordList, statusLabels } from './shared';

const base = '/api/programs/people', sections: [string, [string, string][]][] = [['기본 정보', [['code', '식별번호'], ['gender', '성별'], ['age', '나이'], ['ageAsOf', '나이 기준일'], ['classification1', '분류1'], ['classification2', '분류2'], ['employment', '직업']]], ['찾은 정보', [['foundDate', '찾B 날짜'], ['foundTime', '찾은 시간'], ['place', '찾은 장소'], ['tool', '사용 도구'], ['residence', '거주지'], ['teacher', '교사'], ['worker', '담당자'], ['reason', '사유']]], ['인도자', [['introducerName', '인도자 이름'], ['introducerOrg', '인도자 소속']]],
  ['일정·단계 날짜', [['appointment', '확정 일정'], ['manpikDate', '만픽일'], ['findADate', '찾A일'], ['habBDate', '합B일'], ['habADate', '합A(육따)일'], ['youngTtaDate', '영따일'], ['bokshinDate', '복신일'], ['cardReceivedDate', '신카접수일'], ['centerRegisteredDate', '센터등록일']]], ['메모·사용자 정의', [['custom', '사용자 정의 항목(JSON 객체)']]]];
type Panel = { kind: 'detail' | 'edit' | 'delete'; row?: Row };

export default function People() {
  const { permission, me } = useProgram(), options = useBoot<Row>(base + '/options'), calendar = useCalendar(), today = calendar.today || todayInSeoul(), choices = districtOptions(options.districts), labelOf = districtLabeler(choices);
  const defaults = { q: '', stage: '', status: '', district: '', last4: '', from: today, to: today, deleted: '' }, filters = useFilters('people', 'people-query', defaults), { draft, applied } = filters;
  const params = queryString({ q: applied.q.trim(), stageId: applied.stage, status: applied.status, phoneLast4: applied.last4.trim(), foundFrom: applied.from, foundTo: applied.to, ...splitDistrict(applied.district), includeDeleted: applied.deleted });
  const list = useServerList<Row>('people:대상자 목록', base + '/page' + params, { offset: true, fallback: 50, changedAt: targetsChangedAt }), [panel, setPanel] = useState<Panel | null>(null), writable = permission.write && options.canonicalPeopleReadOnly === true;
  const saved = () => { markTargetsChanged(); list.query.reload(); };
  const names = new Map<string, string>((options.stageItems ?? []).map((item: Row) => [item.value, item.label])), order = (options.stages as string[]).filter(id => id !== 'NEW'), stageTag = (id: string) => <Badge kind={'workflow-stage' + (order.includes(id) ? ' stage-tone-' + order.indexOf(id) % 5 : '')}>{names.get(id) || id}</Badge>;
  const submit = (patch?: Partial<typeof draft>) => { if (!filters.submit(patch)) list.query.reload(); }, reset = () => { if (!filters.reset()) list.query.reload(); }, close = () => setPanel(null), text = (key: 'q' | 'last4') => ({ value: draft[key], onChange: (event: React.ChangeEvent<HTMLInputElement>) => filters.set({ [key]: event.target.value }) });
  // 대상자 조회만 허용된 계정도 전도일보에 쓰기 권한이 있으면 이동할 수 있다. 메뉴·읽기 권한은 ProgramLink가 확인한다.
  const canOpenDaily = options.canonicalPeopleReadOnly === true && !!me.permissions.dailyEvangelism?.write;
  return <Page bodyClass="records-surface" actions={<><ExportButton url={base + '/export/items.xlsx' + params} filename="people.xlsx" />{writable && <Button look="primary" icon="plus" onClick={() => setPanel({ kind: 'edit' })}>대상자 등록</Button>}{canOpenDaily && <ProgramLink to="dailyEvangelism" query={{ tab: 'targets' }} className="btn primary"><Icon name="people" />전도일보에서 대상자 관리</ProgramLink>}</>}>
    {!choices.length && <Notice kind="warn">배정된 구역이 없어 표시할 자료가 없습니다. 관리자에게 구역 배정을 요청해 주세요.</Notice>}{permission.write && !writable && <Notice kind="warn">연결된 자료 형식에서는 대상자를 조회만 할 수 있습니다.</Notice>}
    <form className="panel record-filters" aria-label="대상자 검색 조건" onSubmit={event => { event.preventDefault(); submit(); }}><div className="record-filter-primary"><Field label="통합 검색"><input type="search" placeholder="대상자·인도자·교사 이름" maxLength={100} {...text('q')} /></Field><Field label="현재 단계"><Select value={draft.stage} options={[['', '전체 단계'], ...(options.stages as string[]).map(id => [id, names.get(id) || id] as const)]} onValue={stage => filters.set({ stage })} /></Field>
      <div className="record-date-range" role="group" aria-label="찾B 날짜 범위"><Field label="찾B 날짜(부터)"><DateInput label="찾B 날짜(부터)" value={draft.from} max={draft.to} onChange={from => filters.set({ from })} /></Field><span aria-hidden="true">—</span><Field label="찾B 날짜(까지)"><DateInput label="찾B 날짜(까지)" value={draft.to} min={draft.from} onChange={to => filters.set({ to })} /></Field></div><Button look="primary" type="submit" icon="search">조회</Button></div>
      <details className="record-filter-more"><summary><Icon name="filter" />상세 조건</summary><div className="record-filter-grid"><Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...choices]} onValue={district => filters.set({ district })} /></Field><Field label="진행 상태"><Select value={draft.status} options={[['', '전체 상태'], ['active', '진행'], ['dropped', '탈락']]} onValue={status => filters.set({ status })} /></Field>
        <Field label="연락처 끝 4자리"><input inputMode="numeric" maxLength={4} pattern="[0-9]{4}" placeholder="연락처 끝 4자리" autoComplete="off" {...text('last4')} /></Field><label className="record-filter-checkbox"><input type="checkbox" checked={draft.deleted === 'true'} onChange={event => filters.set({ deleted: event.target.checked ? 'true' : '' })} />삭제 포함</label></div></details>
      <PeriodBar from={draft.from} to={draft.to} calendar={calendar} onPick={(from, to) => submit({ from, to })} onReset={reset} /></form>
    <RecordList list={list} title="대상자 목록" unit="명" empty="조건에 맞는 대상자가 없습니다." help={writable ? '이름을 누르면 상세정보를 보고, 행을 더블클릭하면 수정할 수 있습니다.' : '이름을 누르면 대상자의 상세정보와 단계 기록을 볼 수 있습니다.'} onOpen={row => setPanel({ kind: writable && !row.deleted ? 'edit' : 'detail', row })} columns={[column('district', '구역', labelOf), column('className', '반'), column('introducerName', '인도자명'), column('stageId', '단계', row => row.stageId ? stageTag(row.stageId) : '—'),
      column('status', '탈락 여부', row => statusLabels[row.status] ? <Badge kind={row.status === 'dropped' ? 'error' : 'ok'}>{statusLabels[row.status]}</Badge> : '—'), column('classification1', '분류1'), column('classification2', '분류2'), column('name', '대상자명', row => <Button look="record-person-link" onClick={() => setPanel({ kind: 'detail', row })}>{row.name || '이름 미입력'}</Button>, { className: 'mobile-record-primary', value: row => row.name }), column('foundDate', '찾B 날짜', row => row.dateUnknown ? '미기록' : row.foundDate), column('foundTime', '찾은 시간'), column('residence', '거주지'), column('gender', '성별'),
      ...(writable ? [column<Row>('actions', '관리', row => <div className="actions">{!row.deleted && <Button look="small" onClick={() => setPanel({ kind: 'edit', row })}>수정</Button>}<Button look={row.deleted ? 'small' : 'small danger'} onClick={() => setPanel({ kind: 'delete', row })}>{row.deleted ? '삭제 취소' : '삭제'}</Button></div>, { sort: false })] : [])]} />
    {panel?.kind === 'detail' && <Detail row={panel.row!} {...{ labelOf, stageTag, writable }} daily={canOpenDaily && choices.some(([key]) => key === districtKey(panel.row as Row))} onClose={close} onEdit={() => setPanel({ kind: 'edit', row: panel.row })} onDelete={() => setPanel({ kind: 'delete', row: panel.row })} />}
    {panel?.kind === 'edit' && <TargetEditor id={panel.row?.id} initial={panel.row ?? splitDistrict(draft.district)} onClose={close} onSaved={saved} />}{panel?.kind === 'delete' && <Deletion row={panel.row!} onClose={close} onSaved={saved} />}</Page>;
}

function Detail({ row, labelOf, stageTag, writable, daily, onClose, onEdit, onDelete }: { row: Row; labelOf: (row: Row) => string; stageTag: (id: string) => React.ReactNode; writable: boolean; daily: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const name: string = row.name || '이름 미입력';
  return <RecordDialog title={name} onClose={onClose} head={title => <header className="record-detail-head"><span className="record-detail-avatar" aria-hidden="true">{[...name][0]}</span><div>{title}<p className="muted">{[labelOf(row), row.className].filter(Boolean).join(' · ')}</p></div><div className="record-detail-badges">{row.stageId && stageTag(row.stageId)}<Badge kind={row.status === 'active' ? 'ok' : 'error'}>{statusLabels[row.status] || row.status}</Badge>{row.deleted && <Badge kind="warn">삭제됨</Badge>}</div></header>}>
    {sections.map(([title, fields]) => { const entries: [string, unknown][] = fields.filter(([key]) => row[key] !== undefined && row[key] !== null && row[key] !== '').map(([key, label]) => [label, key === 'custom' ? JSON.stringify(row[key]) : key === 'foundDate' && row.dateUnknown ? '미기록' : row[key]]);
      if (title === '기본 정보' && row.hasPhone) entries.push(['연락처', `끝 네 자리 ${row.phoneLast4}`]);
      if (title === '찾은 정보') { if (row.dateUnknown && !row.foundDate) entries.unshift(['찾B 날짜', '미기록']); if (row.dropoutDate) entries.push(['탈락일', row.dropoutDate]); }
      const notes = title === '메모·사용자 정의' && row.notes;
      return entries.length || notes ? <section key={title} className="record-detail-section"><h4>{title}</h4>{entries.length > 0 && <DetailGrid entries={entries} />}{notes && <p className="record-detail-note">{notes}</p>}</section> : null; })}
    <div className="record-dialog-actions actions">{writable && !row.deleted && <Button look="primary" onClick={onEdit}>대상자 수정</Button>}{writable && <Button look={row.deleted ? '' : 'danger'} onClick={onDelete}>{row.deleted ? '삭제 취소' : '대상자 삭제'}</Button>}
      {daily && !row.deleted && <ProgramLink to="dailyEvangelism" className="btn primary" query={{ tab: 'targets', regionCode: row.regionCode, districtCode: row.districtCode, targetId: String(row.id) }}>전도일보에서 이 대상자 관리</ProgramLink>}<Button aria-label="대상자 상세 닫기" onClick={onClose}>닫기</Button></div></RecordDialog>;
}
function Deletion({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const url = `${base}/items/${encodeURIComponent(row.id)}/deletion`, query = useCurrentItem<Row>(url), info = query.data, [reason, setReason] = useState(''), restoring = !!(info?.deleted ?? row.deleted), blocked = info?.pendingDrafts > 0, word = restoring ? '삭제 취소' : '삭제', linked: Row = info?.linked ?? {};
  return <RecordDialog title={`대상자 ${word} · ${row.name}`} onClose={onClose}>{query.error ? <LoadError error={query.error} retry={query.reload} /> : !info ? <Notice>연결 자료를 확인하는 중입니다.</Notice> : <>
    <p>{restoring ? '대상자를 현재 관리 목록으로 복구합니다.' : '현재 대상자·콜링 목록과 미확정 일보 조회에서 제외합니다. 원본 대상자, 신청서·동의, 단계·콜링 이력과 확정된 과거 일보는 보존하며 삭제 취소로 복구할 수 있습니다.'}</p>
    <p className={blocked ? 'notice warn' : 'muted'}>{blocked ? '작성 중인 일보 변경이 있습니다. 먼저 확정하거나 변경을 취소해 주세요.' : `연결 자료: 대상자 ${linked.people || 0}건 · 콜링시트 ${linked.callingSheets || 0}건 · 콜링 ${linked.calls || 0}건 (원본 보존)`}</p>
    <Field label={restoring ? '복구 사유 *' : '삭제 사유 *'}><textarea maxLength={500} rows={3} required value={reason} onChange={event => setReason(event.target.value)} /></Field></>}
    <div className="record-dialog-actions actions"><ActionButton look={restoring ? 'primary' : 'danger'} disabled={!info || blocked} success={restoring ? '복구했습니다.' : '삭제했습니다.'} onDone={() => { onSaved(); onClose(); }} run={async () => { if (!reason.trim()) throw new Error('사유를 입력해 주세요.'); await api.write('POST', url + (restoring ? '/restore' : ''), { revision: info!.revision, reason: reason.trim() }); }}>{word}</ActionButton><Button onClick={onClose}>닫기</Button></div></RecordDialog>;
}
