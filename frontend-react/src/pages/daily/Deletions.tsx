import { useId, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { column, ReportGrid } from '../../components/report/Report';
import { Badge, Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { useCurrentItem, type ReportQuery } from '../../hooks/useData';
import type { Row } from '../../types/common';
import { data as url } from './shared';

const labels: Record<string, string> = { PENDING: '검토 대기', APPROVED: '삭제 완료', REJECTED: '반려' }, time = (value?: string) => value ? new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '—';
const State = ({ row }: { row: Row }) => <Badge kind={row.status === 'PENDING' ? 'warn' : row.status === 'APPROVED' ? 'ok' : 'error'}>{labels[row.status] || row.status}</Badge>;

export function Deletions({ query, onChanged }: { query: ReportQuery<Row[]>; onChanged: () => void }) {
  const [filter, setFilter] = useState('ALL'), [open, setOpen] = useState<string | null>(null), rows = query.data ?? [], shown = rows.filter(row => filter === 'ALL' || row.status === filter), detail = (row: Row) => <Button look="small" onClick={() => setOpen(row.id)}>상세·검토</Button>;
  if (query.error && !query.data) return <LoadError error={query.error} retry={query.reload} />;
  if (!query.data) return <Notice>삭제 내역을 조회하는 중입니다.</Notice>;
  return <section className="panel daily-deletion-panel"><div className="daily-report-heading"><h3>찾B 삭제 내역</h3><span className="muted" role="status">{shown.length}건</span></div><Notice>구역에서 직접 삭제한 내역과 기존 삭제 상신 이력을 표시합니다. 이전 검토 대기 건은 최종 관리자 admin이 처리할 수 있습니다.</Notice>
    <Field label="처리 상태"><Select value={filter} aria-label="삭제 처리 상태" options={[['PENDING', '검토 대기'], ['ALL', '전체 처리 이력'], ['APPROVED', '삭제 완료'], ['REJECTED', '반려']]} onValue={setFilter} /></Field>
    <div><div className="daily-deletion-desktop"><ReportGrid<Row> plain title="찾B 삭제 내역" rows={shown} rowKey={row => row.id} empty="해당 상태의 삭제 내역이 없습니다." columns={[column('date', '일보 일자'), column('districtName', '구역'), column('name', '대상자'), column('introducer', '인도자'), column('reason', '사유'), column('requesterName', '요청·처리자'), column('requestedAt', '요청·처리 시각', row => time(row.requestedAt), { value: row => row.requestedAt }), column('status', '상태', row => <State row={row} />), column('actions', '관리', detail, { sort: false })]} /></div>
      {shown.length ? <ul className="daily-deletion-cards" aria-label="삭제 내역 목록">{shown.map(row => <li key={row.id}><div className="daily-deletion-card-title"><strong>{row.name}</strong><State row={row} /></div><p className="muted">{row.date} · {row.districtName}</p><p className="muted">인도자 {row.introducer || '미지정'}</p><p>{row.reason}</p><p className="muted">상신 {row.requesterName} · {time(row.requestedAt)}</p>{detail(row)}</li>)}</ul> : <div className="daily-deletion-mobile-empty"><Notice>해당 상태의 삭제 내역이 없습니다.</Notice></div>}</div>
    {open && <Review id={open} onClose={() => setOpen(null)} onChanged={onChanged} />}</section>;
}
function Review({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const heading = useId(), endpoint = url + '/deletion-requests/' + encodeURIComponent(id), query = useCurrentItem<Row>(endpoint), detail = query.data, row: Row = detail?.request ?? {}, impact: Row = detail?.impact ?? {}, [note, setNote] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function review(decision: 'APPROVE' | 'REJECT') {
    if (decision === 'REJECT' && !note.trim()) return setError('반려 사유를 입력해 주세요.');
    if (!confirm(decision === 'APPROVE' ? `${row.name}의 찾B 신규 등록과 대상자·콜링시트·연결 콜링 기록을 삭제할까요? 신청서 원본은 보관됩니다.` : '이 삭제 상신을 반려할까요?')) return;
    setBusy(true); setError('');
    try { await api.write('POST', endpoint + '/review', { decision, note: note.trim() }); toast(decision === 'APPROVE' ? '승인하여 삭제했습니다. 신청서 원본은 보관됩니다.' : '삭제 상신을 반려했습니다.', 'ok'); onClose(); onChanged(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); }
  }
  const fields: [string, unknown][] = [['대상자', row.name], ['일보 일자', row.date], ['구역', row.districtName], ['인도자', row.introducer || '—'], ['상신자', row.requesterName], ['상신 시각', time(row.requestedAt)], ['상신 사유', row.reason], ['상태', labels[row.status]], ['처리자', row.reviewerName || '—'], ['처리 시각', time(row.reviewedAt)], ['검토 의견', row.reviewNote || '—']];
  return <Dialog className="panel daily-deletion-dialog" labelledBy={heading} onClose={onClose} locked={busy}><h3 id={heading}>찾B 삭제 내역 상세</h3>{query.error ? <LoadError error={query.error} retry={query.reload} /> : !detail ? <Notice>삭제 내역을 불러오는 중입니다.</Notice> : <><dl className="daily-deletion-detail">{fields.flatMap(([title, value]) => [<dt key={title}>{title}</dt>, <dd key={title + 'v'}>{String(value ?? '')}</dd>])}</dl><Notice kind={detail.canApprove ? 'warn' : 'info'}>{detail.message}</Notice>
    <p className="muted">대상자 {impact.people || 0}건 · 콜링시트 {impact.callingSheets || 0}건 · 연결 콜링 {impact.calls || 0}건 · 전도일보 신규 이력 {impact.newFindings || 0}건</p>{detail.canReview && <Field label="검토 의견 / 반려 사유"><textarea rows={3} maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></Field>}</>}
    <div role="alert">{error && <Notice kind="error">{error}</Notice>}</div><div className="actions daily-deletion-actions" aria-busy={busy}><Button disabled={busy} onClick={onClose}>닫기</Button>{detail?.canReview && <><Button disabled={busy} onClick={() => void review('REJECT')}>반려</Button><Button look="danger" disabled={busy || !detail.canApprove} onClick={() => void review('APPROVE')}>승인 후 삭제</Button></>}</div></Dialog>;
}
