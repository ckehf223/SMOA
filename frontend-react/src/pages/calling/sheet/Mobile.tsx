import { preferredCallingRound } from '@legacy/calling-sheet-state.js';
import { useState, type ReactNode } from 'react';
import { Button, Field } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import type { Row } from '../../../types/common';
import { HistoryToggle } from './Attempts';
import { rowState, useSheet } from './context';
import { AssignButton, callerLock, displayRow, NotionField, SheetInput } from './Fields';
import { SaveStatus } from './SaveStatus';
import { useRow, useStore } from './store';

/** 모바일 목록. 한 사람을 누르면 그 사람만 다루는 창을 연다. */
export function WorkList({ rows, empty, onOpen, action, pick }: { rows: Row[]; empty: string; onOpen: (row: Row, anchor: HTMLElement) => void; action?: (row: Row) => ReactNode; pick?: { all: ReactNode; box: (row: Row) => ReactNode } }) {
  return <div className="calling-work-list" role="list" aria-label="콜링 대상자 목록">{pick && rows.length > 0 && <label className="calling-work-pick-all">{pick.all} 이 페이지 모두 선택</label>}{rows.map(row => <WorkItem key={row.id} {...{ row, onOpen, action }} pick={pick?.box(row)} />)}{!rows.length && <p className="calling-work-empty muted">{empty}</p>}</div>;
}
function WorkItem({ row, onOpen, action, pick }: { row: Row; onOpen: (row: Row, anchor: HTMLElement) => void; action?: (row: Row) => ReactNode; pick?: ReactNode }) {
  const ctx = useSheet(), { store, notion, opts, districtName } = ctx; useRow(store, row);
  const shown = displayRow(ctx, row), state = rowState(ctx, row), day = (value: string) => value.slice(5).replace('-', '.');
  return <article role="listitem" className={['calling-work-item', action && 'has-row-action', pick && 'calling-work-pickable', store.problem(row) && 'notion-save-error'].filter(Boolean).join(' ')}>{pick && <label className="calling-work-pick">{pick}</label>}<button type="button" className={'calling-work-row' + (state.dirty ? ' is-dirty' : '')} aria-label={row.targetName + ' 콜링 열기'} onClick={event => onOpen(row, event.currentTarget)}>
    <div className="calling-work-row-head"><strong>{shown.targetName}</strong><span className="calling-work-status">{state.dirty && !notion ? '미저장' : !state.status || state.status === 'NEW' ? '신규' : state.status}</span></div><div className="calling-work-row-meta">{districtName(shown)} · {shown.introducerName || '인도자 미지정'}</div>
    <div className="calling-work-row-bottom"><span className={state.result ? 'calling-work-result' : 'muted'}>{state.result || '아직 콜링 결과가 없습니다.'}</span><small className="muted">{state.latest?.date ? day(state.latest.date) : row.foundDate ? '찾기 ' + day(row.foundDate) : ''}</small><span className="calling-work-open">{opts.canWrite && !row.deleted ? '기록' : '보기'}</span><Icon name="chevron" /></div></button>{action?.(row)}</article>;
}

const notionDetails = [['sexCode', '성별'], ['ageText', '나이'], ['residence', '거주지'], ['preferredPlace', '선호 장소'], ['consultTopic', '컨설팅 주제']] as const;
/** 한 사람의 담당·결과·만픽 정보를 입력한다. 이전·다음으로 목록 순서대로 넘어간다. */
export function Workspace({ rows, id, anchor, query, onMove, onClose, onRemove }: { rows: Row[]; id: string; anchor: HTMLElement; query: Row; onMove: (row: Row) => void; onClose: () => void; onRemove?: (row: Row) => Promise<boolean> }) {
  const ctx = useSheet(), { store, notion, narrow, opts, rounds, districtName, openAttempt } = ctx, index = rows.findIndex(row => row.id === id), row = rows[index];
  useStore(store); useRow(store, row);
  const [picked, setPicked] = useState<{ id: string; code: string } | null>(null), code = picked?.id === id ? picked.code : preferredCallingRound(row, store.draft(row) as never, rounds as never[], query);
  const shown = displayRow(ctx, row), state = rowState(ctx, row), writable = opts.canWrite && !row.deleted, busy = store.saving, round = rounds.find(item => item.code === code) ?? rounds[0], assigned = state.assignments.find((item: Row) => item.code === round.code), draft = store.draft(row)?.attempts.get(round.code), stored: Row | null | undefined = draft ? draft.action === 'reset' ? null : draft : row.roundResults?.[round.code];
  const move = (step: number) => { onMove(rows[index + step]); document.querySelector('.calling-work-body')?.scrollTo(0, 0); };
  const paging = (step: number, label: string, icon: string) => <button type="button" className="btn" aria-label={label} disabled={busy || !rows[index + step]} onClick={() => move(step)}><Icon name={icon} /></button>, field = (key: string, label: string) => <div className="field" key={key}><span className="field-label">{label}</span><NotionField row={row} field={key} /></div>;
  return <Dialog anchor={notion && !narrow ? anchor : null} preferSide className="calling-work-dialog" label="콜링 대상자 기록" locked={busy} onClose={onClose}><header className="calling-work-head"><button type="button" className="btn calling-work-back" aria-label="목록으로 돌아가기" disabled={busy} onClick={onClose}><Icon name="back" /></button><div><h2>{shown.targetName}</h2><span className="muted">{districtName(shown)} · {index + 1} / {rows.length}명</span></div><div className="calling-work-paging">{paging(-1, '이전 대상자', 'back')}{paging(1, '다음 대상자', 'chevron')}</div></header>
    <div key={row.id} className="calling-work-body" inert={busy}><section className="calling-work-contact">{notion ? <div className="notion-mobile-contact-fields">{field('targetName', '대상자')}{field('phone', '연락처')}{field('introducerName', '인도자')}{field('district', '구역')}{field('foundDate', '찾기일')}</div>
      : <div><strong>{row.phone || (row.phoneLast4 ? '연락처 끝 ' + row.phoneLast4 : '연락처 없음')}</strong><small className="muted calling-work-contact-meta">{row.introducerName && <span>인도자 {row.introducerName}</span>}{row.foundDate && <span className="calling-work-contact-date">찾기 {row.foundDate}</span>}</small></div>}</section>
      <section className="calling-work-record">{notion && field('callStatus', '콜링 상태')}<Field label="콜링 차수"><select aria-label="기록할 콜링 차수" value={round.code} onChange={event => setPicked({ id, code: event.target.value })}>{rounds.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}</select></Field>
        <div className="calling-work-selected-round"><div className="field"><span className="field-label">담당자</span><AssignButton row={row} round={round} /></div><div className="calling-work-last"><small className="muted">선택한 차수의 결과</small><strong>{stored?.result || '아직 입력하지 않았습니다.'}</strong>{stored?.notes && <p>{stored.notes}</p>}{stored?.date && <small className="muted">{[stored.date, stored.caller].filter(Boolean).join(' · ')}</small>}</div>
          {writable && opts.canRecordAttempts && <Button look="primary" className="calling-work-record-action" disabled={!assigned?.callerName} onClick={event => openAttempt(row, round.code, event.currentTarget)}>{stored ? '결과 수정' : '결과 입력'}</Button>}{writable && !row.assignmentDuplicate && !assigned?.callerName && <p className="muted calling-work-help">{callerLock(row, code) || '담당자를 선택하면 바로 결과를 입력할 수 있습니다.'}</p>}</div>
        {notion && <div className="field"><span className="field-label">콜링 결과 직접 입력</span><NotionField row={row} field="callResult" /><small className="muted">구역자체콜링 등 일반 결과를 입력합니다.</small></div>}<HistoryToggle row={row} /></section>
      <details className="calling-work-extra"><summary>만픽 정보 · 콜링 특이사항</summary><div className="calling-work-extra-fields">{notion ? <>{field('manpikConfirmedAt', '만픽 날짜')}{field('manpikInfo', '만픽 정보')}{field('notes', '콜링 특이사항')}</> : <><Field label="만픽 날짜"><SheetInput row={row} field="manpikConfirmedAt" label="만픽 날짜" /></Field><Field label="만픽 정보"><SheetInput row={row} field="manpikInfo" label="만픽 정보" max={1000} /></Field><Field label="콜링 특이사항"><SheetInput row={row} field="notes" label="콜링 특이사항" max={2000} /></Field></>}</div></details>
      <details className="calling-work-extra"><summary>대상자 정보</summary>{notion ? <div className="notion-mobile-details">{notionDetails.map(([key, label]) => field(key, label))}</div> : <dl>{[['성별 · 나이', [row.sexCode, row.ageText].filter(Boolean).join(' · ')], ['거주지', row.residence], ['선호 장소', row.preferredPlace], ['컨설팅 주제', row.consultTopic], ['신청 비고', row.applicationRemarks]].map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text || '—'}</dd></div>)}</dl>}
        {onRemove && <Button look="danger" onClick={() => void onRemove(row)}>{row.deleted ? '휴지통에서 복구' : '휴지통으로 이동'}</Button>}</details></div>
    <footer className="calling-work-footer">{store.autosave ? <SaveStatus /> : <><small role="status">{busy ? '저장하고 있습니다.' : state.dirty ? '이 대상자의 변경 내용이 미저장 상태입니다.' : store.drafts.size ? `다른 대상자 ${store.drafts.size}건이 미저장 상태입니다.` : '저장하지 않은 변경이 없습니다.'}</small>{writable && !notion && <Button look="primary" disabled={busy || !state.dirty} onClick={() => void store.persist(row)}>{busy ? '저장 중…' : '변경 저장'}</Button>}</>}</footer></Dialog>;
}
