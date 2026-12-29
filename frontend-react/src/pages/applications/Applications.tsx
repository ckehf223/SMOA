import { useEffect, useRef, useState, type ReactNode } from 'react';
import { applicationText } from '../../../../frontend/assets/js/application-text.js';
import { useTabSearch } from '../../hooks/useWorkspace';
import { Page } from '../../components/layout/Page';
import { PeriodPresets, column } from '../../components/report/Report';
import { Badge, Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { PageSize, TablePagination } from '../../components/ui/Pagination';
import { QualificationBadge } from '../../components/ui/QualificationBadge';
import { currentWeek } from '../../domain/scope';
import { useCalendar, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useServerList } from '../../hooks/useServerList';
import { useProgram } from '../../hooks/useSession';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { ApplicationActions, ApplicationEntry } from './Management';
import { QualificationReview } from './QualificationReview';
import { Resubmission } from './Resubmission';
import { ViewerSettings } from './ViewerSettings';
import { ApplicationDialog, assignmentLabel, display, isUnapplied, submitted, type Changed } from './shared';

const places = ['잠실', '건대', '군자', '천호'], assignments = [['all', '전체'], ['assigned', '배정됨'], ['unassigned', '검토·배정 대기'], ['cancelled', '신규 취소·원본 보관']] as const, uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
type Mode = 'detail' | 'qualification' | 'resubmission';
const modeText = { detail: ' 신청서', qualification: ' 합자 판별', resubmission: ' 재상신' };

/** 전화번호 전체를 붙여 넣으면 끝 네 자리만 검색에 쓴다. */
function searchText(raw: string) {
  const text = raw.normalize('NFKC').trim(), digits = text.replace(/\D/g, '');
  return /^(?:\+82|01[016789])[\d ().-]+$/.test(text) && digits.length >= 10 && digits.length <= 13 ? digits.slice(-4) : raw.trim();
}

export default function Applications() {
  const { programId, permission, me } = useProgram(), calendar = useCalendar(), url = useTabSearch(), base = '/api/programs/' + programId, routed = url.get('applicationId');
  const filters = useFilters(programId, 'application-query', { ...currentWeek(calendar.weekStart), search: '', assigned: programId === 'applicationReview' ? 'unassigned' : 'all', place: '' }), { draft, applied } = filters;
  const list = useServerList<Row>(programId + ':접수 목록', base + '/page' + queryString({ from: applied.from, to: applied.to, q: applied.search, assignment: applied.assigned, place: applied.place })), { query } = list;
  const [open, setOpen] = useState<{ row: Row; mode: Mode } | null>(() => routed && uuid.test(routed) ? { row: { applicationId: routed }, mode: 'detail' } : null), [adding, setAdding] = useState(false);
  const submit = (patch: Partial<typeof draft> = {}) => { if (!filters.submit({ search: searchText(draft.search), ...patch })) query.reload(); };
  const filtered = !!(applied.from || applied.to || applied.search || applied.place || applied.assigned !== 'all'), canAdd = me.admin && programId === 'yeobeakApplications' && permission.write;
  const canResubmit = (programId === 'applicationReview' ? permission : me.permissions.applicationReview)?.write, nothing = (row: Row) => row.qualificationStatus === 'CALLING_ONLY' || isUnapplied(row);
  return <Page bodyClass="yeobeak-applications">
    <form className="panel ya-filters" aria-label="신청서 조회 조건" onSubmit={event => { event.preventDefault(); submit(); }}>
      <div className="ya-filter-pair ya-date-pair"><Field label="접수 시작일"><DateInput label="접수 시작일" value={draft.from} max={draft.to} onChange={from => filters.set({ from })} /></Field><Field label="접수 종료일"><DateInput label="접수 종료일" value={draft.to} min={draft.from} onChange={to => filters.set({ to })} /></Field></div>
      <Field label="신청서 검색"><input type="search" maxLength={100} autoComplete="off" placeholder="이름, 전화번호 끝 4자리" value={draft.search} onChange={event => filters.set({ search: event.target.value })} /></Field>
      <div className="ya-filter-pair"><Field label="배정 상태"><Select value={draft.assigned} options={assignments} onValue={assigned => filters.set({ assigned })} /></Field><Field label="선호 장소"><Select value={draft.place} options={[['', '전체'], ...places]} onValue={place => filters.set({ place })} /></Field></div>
      <div className="ya-filter-actions"><Button look="primary" type="submit" icon="search" disabled={query.fetching}>조회</Button><Button onClick={() => { if (!filters.reset()) query.reload(); }}>초기화</Button></div>
      <PeriodPresets className="ya-period-buttons" daysFirst all from={draft.from} to={draft.to} options={calendar} onPick={(from, to) => submit({ from, to })} /></form>
    <div className="ya-status">{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!query.data} /> : query.fetching && <Notice>신청서를 조회하는 중입니다.</Notice>}</div>
    <section className="panel ya-list" aria-labelledby="yeobeak-list-title"><header className="ya-list-head table-view-heading-row"><div className="ya-list-heading"><h3 id="yeobeak-list-title" tabIndex={-1}>접수 목록</h3><span className="ya-result-count" role="status">{query.data && list.total.toLocaleString('ko-KR') + '건'}</span></div>
      <div className="ya-list-actions">{me.admin && programId === 'yeobeakApplications' && <ViewerSettings />}{canAdd && <Button onClick={() => setAdding(true)}>신청서 신규 등록</Button>}<PageSize value={list.size} onChange={list.setSize} /></div></header>
      {filtered && <p className="ya-applied-filter">{[applied.from || applied.to ? `${applied.from || '처음'} ~ ${applied.to || '최근'}` : '', applied.search && '검색 결과', applied.assigned !== 'all' && assignments.find(([key]) => key === applied.assigned)?.[1], applied.place].filter(Boolean).join(' · ')}</p>}
      <div className="ya-results" aria-busy={query.fetching}>{query.data && (list.items.length ? <><DataTable<Row> id={programId + '.applications'} label="접수 목록" className="ya-table" mobileCards paging={false} rows={list.items} rowKey={row => row.applicationId} columns={[
        column('name', '신청자', row => <button type="button" className="ya-name" aria-label={`${display(row.name)} 신청서 보기 (${submitted(row.submittedAt)})`} onClick={() => setOpen({ row, mode: 'detail' })}>{display(row.name)}<span aria-hidden="true">›</span></button>, { className: 'mobile-record-primary', value: row => display(row.name) }),
        column('submittedAt', '접수 일시', row => submitted(row.submittedAt), { value: row => row.submittedAt }), column('location', '선호 장소', row => display(row.location)), column('assignment', '배정 구역', assignmentLabel), column('referral', '추천인', row => display(row.referral)),
        column('decision', '합자 판별', row => row.qualificationStatus === 'CALLING_ONLY' ? '—' : isUnapplied(row) ? '업무 반영 대기' : <QualificationBadge value={row.qualificationDecision} aria-label={display(row.name) + ' 합자 판별 보기'} onClick={() => setOpen({ row, mode: 'qualification' })} />),
        ...(canResubmit ? [column<Row>('resubmit', '재상신', row => nothing(row) ? '—' : <Button look="small" onClick={() => setOpen({ row, mode: 'resubmission' })}>재상신</Button>, { sort: false })] : [])]} />
        <TablePagination page={list.page} pages={list.pages} label="신청서 목록 페이지" busy={query.fetching} onPage={list.setPage} /></>
        : <div className="ya-empty"><Icon name="file" /><strong>{filtered ? '조회 조건에 맞는 신청서가 없습니다.' : '접수된 신청서가 없습니다.'}</strong>{filtered && <p>접수 날짜, 검색어 또는 분류를 바꿔 다시 조회해 주세요.</p>}</div>)}</div></section>
    {open && <Detail key={open.row.applicationId + open.mode} {...open} base={base} onClose={() => setOpen(null)} reloadList={query.reload} />}
    {adding && <ApplicationEntry base={base} onClose={() => setAdding(false)} onSaved={applicationId => { query.reload(); setOpen({ row: { applicationId }, mode: 'detail' }); }} />}</Page>;
}

function Detail({ row, mode, base, onClose, reloadList }: { row: Row; mode: Mode; base: string; onClose: () => void; reloadList: () => void }) {
  const query = useReport<Row>(base + '/items/' + encodeURIComponent(row.applicationId)), data = query.data, name = data?.name ?? row.name, at = data?.submittedAt ?? row.submittedAt;
  const changed: Changed = outcome => { reloadList(); if (!outcome?.resubmitted && outcome?.refreshDetail !== false) query.reload(); };
  const [copyStatus, setCopyStatus] = useState<'done' | 'manual' | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const canCopy = mode === 'detail' && !!data && !query.fetching && !query.error;
  useEffect(() => {
    if (copyStatus === 'manual') { area.current?.focus(); area.current?.select(); }
    if (copyStatus !== 'done') return;
    const timer = window.setTimeout(() => setCopyStatus(null), 3000);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);
  async function copy() {
    if (!canCopy) return;
    const text = applicationText(data, data.phone);
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('done');
    } catch {
      if (area.current) { area.current.focus(); area.current.select(); }
      else setCopyStatus('manual');
    }
  }
  const headerAction = mode === 'detail' && <Button look="small" className="ya-copy-action" icon="copy" disabled={!canCopy} onClick={copy} title={data?.phone ? '전체 연락처를 포함해 복사합니다.' : undefined}>
    <span aria-live="polite">{copyStatus === 'done' ? '복사 완료' : '텍스트 복사'}</span>
  </Button>;
  return <ApplicationDialog title={name ? display(name) + modeText[mode] : '신청서 상세'} subtitle={at ? submitted(at) : ''} onClose={onClose} headerAction={headerAction}>
    {canCopy && copyStatus === 'manual' && <div className="ya-manual-copy">
      <p role="status">자동 복사를 사용할 수 없습니다. 아래 내용을 직접 복사해 주세요.</p>
      <textarea ref={area} readOnly spellCheck={false} rows={6} aria-label="신청서 텍스트" value={applicationText(data, data.phone)} />
    </div>}
    {query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!data} /> : !data && <Notice>신청서 상세를 불러오는 중입니다.</Notice>}
    {data && (mode === 'qualification' ? <QualificationReview base={base} application={data} onChanged={changed} /> : mode === 'resubmission' ? <Resubmission application={data} onChanged={changed} /> : <><ApplicationDetails row={data} /><ApplicationActions base={base} application={data} onChanged={changed} onDeleted={() => { onClose(); reloadList(); }} /></>)}</ApplicationDialog>;
}

type Pair = [string, ReactNode, boolean?];
const Group = ({ title, values, className = '' }: { title: string; values: Pair[]; className?: string }) => <section className={`ya-detail-group ${className}`.trim()}><h4>{title}</h4><dl className="ya-detail-fields">{values.map(([label, value, wide]) => <div key={label} className={wide ? 'ya-wide' : undefined}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl></section>;
function ApplicationDetails({ row }: { row: Row }) {
  const plans = ((Array.isArray(row.plans?.selected) ? row.plans.selected : []) as unknown[]).filter((value): value is string => typeof value === 'string' && !!value), gender = ({ M: '남', F: '여', MALE: '남', FEMALE: '여' } as Record<string, string>)[row.gender] || row.gender;
  const birth = row.originalBirthDate ?? (/^\d{8}$/.test(row.birthDate ?? '') ? row.birthDate.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') : row.birthDate);
  return <><div className="ya-detail-overview"><div className="ya-applicant-column"><Group title="신청자 정보" className="ya-applicant-information" values={[['이름', row.name], ['성별', gender], ['생년월일·나이 원문', birth], ['한국나이', row.age || '해석되지 않음 — 원문 확인'], ['연락처', row.phone || (/^\d{4}$/.test(row.phoneLast4 ?? '') && '끝 4자리 ' + row.phoneLast4)], ['거주지', row.residence]]} />
    <Group title="신청 정보" className="ya-application-information" values={[['1–2년 이내 계획', plans.length > 0 && <ul className="ya-plan-list">{plans.map(plan => <li key={plan}>{plan}</li>)}</ul>, true], ...(row.plans?.other ? [['기타 계획', row.plans.other, true] as Pair] : []), ['가능 일정 원문', row.availability, true], ['비고', row.notes, true]]} /></div>
    <Group title="신청 응답" className="ya-application-response" values={[['공부·종사 분야', row.field, true], ['직종', row.occupation], ['선호 장소', row.location], ['추천인', row.referral], ['배정 구역', assignmentLabel(row)], ['필요한 디렉팅', row.directing, true]]} /></div>
    <section className="ya-consent" aria-label="개인정보 동의"><strong>개인정보 수집·이용</strong><Badge kind={row.consented ? 'ok' : 'warn'}>{row.consented == null ? '확인 필요' : row.consented ? '동의' : '미동의'}</Badge><span className="muted">동의 일시 {submitted(row.consentedAt)}</span></section></>;
}
