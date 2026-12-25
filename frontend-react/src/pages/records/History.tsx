import { Page } from '../../components/layout/Page';
import { column } from '../../components/report/Report';
import { Button, Field, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { useBoot } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useServerList } from '../../hooks/useServerList';
import { todayInSeoul } from '../../lib/dates';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { districtLabeler, districtOptions, RecordList } from './shared';

const base = '/api/programs/history', kinds: Record<string, string> = { STAGE: '단계', STATUS: '상태', CHANGE: '변경' }, blank = { person: '', from: '', to: '', kind: '' };
const types: Record<string, string> = { CREATED: '등록', UPDATED: '수정', STAGE_CHANGED: '단계 이동', STAGE_BASELINE: '단계 기준(최초)', DROPPED: '탈락', RESTORED: '복귀', STATUS_CHANGED: '상태 변경', DELETED: '삭제', UNDELETED: '삭제 취소', PHONE_CHANGED: '연락처 변경', ACTIVITY_CHANGED: '활동 변경' };
const effective = (row: Row) => (row.effectiveAt ?? '').replace('T', ' ').replace(/:00$/, '') + (row.timeUnknown ? ' (시각 미상)' : '');

export default function History() {
  const options = useBoot<Row>(base + '/options'), labelOf = districtLabeler(districtOptions(options.districts)), today = todayInSeoul(), filters = useFilters('history', 'history-query', { ...blank, from: today, to: today }, null, blank), { draft, applied } = filters;
  const list = useServerList<Row>('history:변경 이력', base + '/page' + queryString({ personId: applied.person.trim(), from: applied.from, to: applied.to, kind: applied.kind }), { offset: true, fallback: 50 });
  return <Page bodyClass="records-surface"><form className="panel" onSubmit={event => { event.preventDefault(); if (!filters.submit()) list.query.reload(); }}><div className="row"><Field label="대상자 번호"><input inputMode="numeric" placeholder="대상자 번호(선택)" maxLength={19} value={draft.person} onChange={event => filters.set({ person: event.target.value })} /></Field><Field label="구분"><Select value={draft.kind} options={[['', '전체'], ...Object.entries(kinds)]} onValue={kind => filters.set({ kind })} /></Field>
    <Field label="시작일"><DateInput label="시작일" value={draft.from} onChange={from => filters.set({ from })} /></Field><Field label="종료일"><DateInput label="종료일" value={draft.to} onChange={to => filters.set({ to })} /></Field><Button type="submit">조회</Button><Button look="ghost" onClick={() => { if (!filters.reset()) list.query.reload(); }}>조건 초기화</Button></div></form>
    <RecordList list={list} title="변경 이력" bare unit="건" columns={[column('recordedAt', '기록 시각', row => row.recordedAt ? new Date(row.recordedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false }) : '', { value: row => row.recordedAt }), column('effectiveAt', '적용 시각', effective), column('kind', '구분', row => kinds[row.kind] || row.kind), column('type', '종류', row => types[row.type] || row.type), column('district', '구역', labelOf), column('personId', '대상자', undefined, { className: 'mobile-record-primary' }), column('fromValue', '이전'), column('toValue', '이후'), column('reason', '사유'), column('actorName', '처리자')]} /></Page>;
}
