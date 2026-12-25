import { useState } from 'react';
import { api } from '../../api/client';
import { ActionButton } from '../../components/form/Editor';
import { Badge, LoadError, Notice } from '../../components/ui/basic';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { count, data as url, type Scope } from './shared';

export function Holds({ scope, canRestore, cutoff, onRestored }: { scope: Scope; canRestore: boolean; cutoff: string | null; onRestored: (result: Row) => void }) {
  const { me } = useProgram(), [open, setOpen] = useState(false), query = useReport<Row>(url + '/holds' + queryString({ regionCode: scope.regionCode, districtCode: scope.districtCode })), rows: Row[] | undefined = query.stale ? undefined : query.data?.items ?? (query.data ? [] : undefined);
  const waiting = (row: Row) => row.kind === 'QUALIFICATION_PENDING';
  return <details className="panel daily-held-panel" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary><strong>구역 보류함</strong><span className="muted daily-held-count" aria-live="polite">{query.error ? '조회 실패' : rows ? count(rows.length) + '건' : '조회 중…'}</span></summary><div className="daily-held-body" role="status" aria-busy={query.fetching}>
    {query.error ? <LoadError error={query.error} retry={query.reload} /> : !rows ? <Notice>구역 보류함을 조회하는 중입니다.</Notice> : <><p className="muted">{cutoff ? '최신 확정일 이전의 일보에서는 보류 내역을 조회할 수 있습니다.' : '구역에서 직접 보류한 건은 오늘 날짜로 복귀하거나 삭제할 수 있습니다.'} 관리자승인 대기중인 신청은 조회만 가능하며 신청서 검토·배정에서 관리합니다.</p>
      {rows.length ? <ul className="daily-report-list">{rows.map((row, index) => <li key={row.holdId ?? row.applicationId ?? index}><div><strong>{row.name}</strong><Badge kind="warn">{waiting(row) ? '관리자승인 대기중' : '보류'}</Badge><span className="muted">{waiting(row) ? '신청일 ' : '보류일 '}{row.date}</span>{row.reason && <p className="daily-held-reason">{waiting(row) ? '관리자 검토 후 승인되면 찾B로 등록됩니다.' : row.reason}</p>}</div>
        {waiting(row) ? me.permissions.applicationReview?.write && <ProgramLink to="applicationReview" className="btn small" query={{ applicationId: row.applicationId }}>관리자 검토</ProgramLink> : canRestore && row.canResubmit && <div className="actions"><Restore row={row} onRestored={onRestored} />
          <ActionButton look="small danger" success="구역 보류함에서 삭제했습니다." onDone={query.reload} confirm={`${row.name} (${row.date}) 보류 건을 삭제할까요?\n보류함에서 사라지고 여기서 다시 복귀할 수 없습니다. 기존 신청서와 이력은 유지됩니다.`} run={() => api.write('DELETE', url + '/holds/' + encodeURIComponent(row.holdId), { revision: row.revision })}>삭제</ActionButton></div>}</li>)}</ul> : <Notice>구역 보류 또는 관리자승인 대기중인 대상자가 없습니다.</Notice>}</>}</div></details>;
}
function Restore({ row, onRestored }: { row: Row; onRestored: (result: Row) => void }) {
  return <ActionButton look="small primary" success="구역 보류함에서 찾B로 복귀했습니다." confirm={`${row.name} 대상을 오늘(${todayInSeoul()}) 날짜의 찾B로 복귀하시겠습니까?`} run={async () => onRestored(await api.write<Row>('POST', `${url}/holds/${encodeURIComponent(row.holdId)}/restore`, { requestId: crypto.randomUUID(), revision: row.revision }))}>찾B로 복귀</ActionButton>;
}
