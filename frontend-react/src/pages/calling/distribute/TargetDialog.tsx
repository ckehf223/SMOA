import { sexLabel } from '@legacy/calling-manpik.js';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../../api/client';
import { Notice } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import type { Row } from '../../../types/common';
import { DialogHead } from './Messages';

interface Props {
  base: string;
  item: Row;
  districtName: (row: Row) => string;
  onClose: () => void;
}

/** 배분 내역과 미진행에서 같은 항목만 조회하고 시트 속성은 편집하지 않는다. */
export function TargetDialog({ base, item: { row, round }, districtName, onClose }: Props) {
  const query = useQuery({
    queryKey: ['assign-target', base, row.id], gcTime: 0,
    queryFn: async ({ signal }) => (await api.get<Row>(`${base}/items/${row.id}/worksheet`, { signal })).item as Row,
  });
  const item = query.data, current: Row | undefined = item?.roundResults?.[round.code], details: Row = current?.details || {};
  const fields: [string, unknown][] = item ? [
    ['구역', districtName(item)], ['인도자', item.introducerName], ['찾기일', item.foundDate],
    ['연락처', item.phone || (item.phoneLast4 ? '끝 ' + item.phoneLast4 : '')], ['성별', sexLabel(item.sexCode as never)],
    ['나이', item.ageText], ['거주지', item.residence], ['학교/직장정보', details.schoolWork], ['MBTI', details.mbti],
    ['컨설팅 주제', item.consultTopic], ['선호 장소', details.preferredPlace || item.preferredPlace],
    ['신청 비고', item.applicationRemarks], ['콜링 특이사항', item.notes], [round.code + '차 콜링자', round.callerName],
    ['결과', current?.result], ['만남 일시', [details.meetingDate, details.meetingTime].filter(Boolean).join(' ')],
    ['결과 특이사항', current?.notes],
  ] : [];
  return <Dialog className="panel cd-dialog ca-target-dialog" label="대상자 정보" onClose={onClose}>
    <DialogHead title={row.targetName + ' · 대상자 정보'} onClose={onClose} />
    <div role="status">{query.error ? <Notice kind="error">{errorMessage(query.error)}</Notice> :
      !item ? '대상자 정보를 불러오는 중입니다.' :
      <dl className="cd-info">{fields.map(([label, value]) => [
        <dt key={label}>{label}</dt>, <dd key={label + '-value'}>{String(value || '—')}</dd>,
      ])}</dl>}</div>
  </Dialog>;
}
