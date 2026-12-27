import { koreaDay, pendingRound } from '@legacy/calling-distribute-model.js';
import { useState } from 'react';
import { Button, Notice } from '../../../components/ui/basic';
import { TablePagination } from '../../../components/ui/Pagination';
import type { Row } from '../../../types/common';
import { useSheet } from './context';
import './pending.css';

interface Props {
  rows: Row[]; total: number; page: number; pages: number; setPage: (page: number) => void;
  search: string; onSearch: (value: string) => void;
  onResult: (row: Row, code: string, anchor: HTMLElement) => void;
}

export function PendingAssignments({ rows, total, page, pages, setPage, search, onSearch, onResult }: Props) {
  const { opts, store, districtName, openHistory, openDetails } = useSheet();
  const [draft, setDraft] = useState(search);
  return <section className="panel pending-calls" aria-label="배분 후 미진행 목록">
    <header>
      <div><h3>배분 후 미진행 <span>{total.toLocaleString('ko-KR')}건</span></h3>
        <small className="muted">배분일 전체 · 현재 차수에 결과가 없는 건</small></div>
      <form onSubmit={event => { event.preventDefault(); const value = draft.trim(); if (value === search) void store.load(); else onSearch(value); }}>
        <input type="search" aria-label="미진행 검색" placeholder="대상자, 콜링자, 인도자" maxLength={100} value={draft} onChange={event => setDraft(event.target.value)} />
        <Button type="submit" look="small" disabled={store.loading}>검색</Button>
        {search && <Button look="small" onClick={() => { setDraft(''); onSearch(''); }}>초기화</Button>}
      </form>
    </header>
    {store.loading ? <Notice>미진행 건을 조회하고 있습니다.</Notice> : !rows.length ?
      <Notice>{search ? '검색 조건에 맞는 미진행 건이 없습니다.' : '배분 후 미진행인 건이 없습니다.'}</Notice> :
      <ul className="pending-call-list">{rows.map(row => {
        const round: Row | null = pendingRound(row);
        if (!round) return null;
        const code = String(round.code);
        return <li key={row.id}>
          <div className="pending-target"><button type="button" onClick={e => openDetails(row, e.currentTarget)}>{row.targetName || '이름 없음'}</button>
            <small className="muted">{[districtName(row), row.introducerName && '인도자 ' + row.introducerName].filter(Boolean).join(' · ')}</small></div>
          <div className="pending-caller"><b>{code}차</b><strong>{round.callerName || '담당자 미표시'}</strong></div>
          <span className="pending-date muted">배분일 {round.assignedAt ? koreaDay(new Date(round.assignedAt)) : '미상'}</span>
          <div className="pending-actions"><Button look="small" onClick={e => openHistory(row, e.currentTarget, code)}>이력</Button>
            {opts.canRecordAttempts && round.callerName && <Button look="small primary" onClick={e => onResult(row, code, e.currentTarget)}>결과 입력</Button>}</div>
        </li>;
      })}</ul>}
    <TablePagination page={page} pages={pages} label="미진행 목록 페이지" busy={store.loading} onPage={setPage} />
  </section>;
}
