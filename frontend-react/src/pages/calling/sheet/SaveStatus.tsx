import { useState } from 'react';
import { SPRING_BUILD } from '../../../api/readonly';
import { ApiError, errorMessage } from '../../../api/client';
import { Button } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import type { Row } from '../../../types/common';
import { useSheet } from './context';
import { notionFields } from './Fields';
import { useStore, type Entry } from './store';

const labels = new Map(notionFields.map(([key, label]) => [key, label]));
const callText = (value?: Row | null) => value?.action === 'reset' ? '초기화' : [value?.caller, value?.date, value?.time, value?.result, value?.notes].filter(Boolean).join(' · ');

/** 노션 시트의 자동저장 상태. 저장하지 못한 입력이 있으면 확인 창에서 내용을 보여준다. */
export function SaveStatus() {
  const { store } = useSheet(), [anchor, setAnchor] = useState<HTMLElement | null>(null); useStore(store);
  const queue = store.autosave, blocked = store.blocked();
  if (!queue) return null;
  return <><span className={'notion-autosave' + (blocked.length ? ' notion-warning' : '')}><span role="status">{blocked.length ? `확인 필요 ${blocked.length}건` : queue.pending ? queue.sending ? '저장 중…' : '입력 중…' : SPRING_BUILD ? '모두 저장됨' : '대기 없음'}</span>{blocked.length > 0 && <Button look="small" onClick={event => setAnchor(event.currentTarget)}>확인</Button>}</span>
    {anchor && blocked.length > 0 && <Dialog anchor={anchor} backdropClose className="notion-popup notion-save-review" label="자동저장 확인" onClose={() => setAnchor(null)}><div className="notion-cell-footer"><strong>자동저장 확인</strong><Button look="small" onClick={() => setAnchor(null)}>닫기</Button></div>{blocked.map(entry => <Review key={entry.row.id} entry={entry} onClose={() => setAnchor(null)} />)}</Dialog>}</>;
}
function Review({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const { store, rounds, districtName } = useSheet(), { row, draft } = entry, problem = entry.problem!, latest = problem.latest, conflict = problem.kind === 'conflict', uncertain = problem.kind === 'uncertain';
  const roundName = (code: string) => rounds.find(round => round.code === code)?.label || code + '차', caller = (code: string) => latest?.rounds?.find((round: Row) => round.code === code)?.callerName, sensitive = draft.attempts.size || draft.rounds.size || 'callResult' in draft.fields;
  const edits: [string, string, string?][] = [...Object.entries(draft.fields).filter(([key]) => key !== 'regionCode').map(([key, value]): [string, string, string?] => key === 'districtCode' ? ['구역', districtName(draft.fields), latest && districtName(latest)] : [labels.get(key) || key, value, latest?.[key]]), ...[...draft.rounds].map(([code, value]): [string, string, string?] => [roundName(code) + ' 담당', value.callerName, caller(code)]),
    ...[...draft.attempts].flatMap(([code, value]): [string, string, string?][] => [...(latest && !draft.rounds.has(code) ? [[roundName(code) + ' 담당', value.caller, caller(code)] as [string, string, string?]] : []), [roundName(code) + ' 결과', callText(value), callText(latest?.roundResults?.[code])]])];
  const locked = problem.error instanceof ApiError && ['DUPLICATE_ASSIGNMENT', 'ROUND_CLOSED'].includes(problem.error.code);
  const message = locked ? errorMessage(problem.error) : conflict ? '다른 변경이 확인되어 저장을 멈췄습니다.' + (sensitive ? ' 현재 값을 확인한 뒤 담당과 결과를 다시 입력하세요.' : '') : uncertain ? '응답을 받지 못했습니다. 같은 요청으로 다시 확인해도 중복으로 기록되지 않습니다.' : errorMessage(problem.error);
  function drop() {
    if (!window.confirm(uncertain ? '서버에 이미 반영됐을 수 있습니다. 대기 중인 입력을 버리고 다시 조회할까요?' : '이 행의 미저장 입력을 버릴까요?')) return;
    onClose(); store.autosave!.resolve(entry, false); store.paint(row);
    if (uncertain) void store.load('saved');
  }
  return <article><h3>{row.targetName}</h3><p>{message}</p>{edits.map(([label, mine, server]) => <section key={label}><strong>{label}</strong><p>내 입력 · {mine || '비어 있음'}</p>{latest && <p>현재 값 · {server || '비어 있음'}</p>}</section>)}
    <div className="notion-cell-footer">{conflict && !sensitive && <Button look="small" onClick={() => { onClose(); store.autosave!.resolve(entry, true); }}>내 입력 반영</Button>}{!conflict && <Button look="small primary" onClick={() => { onClose(); void store.autosave!.retry(entry); }}>다시 시도</Button>}<Button look="small" onClick={drop}>{conflict ? '현재 값 사용' : '입력 버리기'}</Button></div></article>;
}
