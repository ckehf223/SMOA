import '@legacy-css/member-picker.css';
import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Button, Notice } from './basic';
import { errorMessage } from '../../api/client';

export interface MemberOption { id: string; name: string; detail?: string; group?: string }
interface Props {
  title?: string; selected?: string; current?: MemberOption; emptyLabel?: string; recentIds?: string[]; compact?: boolean;
  queryKey: readonly unknown[];
  /** 서버 검색이 없는 명부는 검색어를 무시하고 전체를 돌려줘도 된다. */
  load: (keyword: string) => Promise<MemberOption[]>;
  onSelect: (member: MemberOption) => void; onClose: () => void; anchor?: Element | null;
}
const normalize = (value: string) => value.normalize('NFKC').replace(/\s/g, '').toLocaleLowerCase('ko-KR');
const collator = new Intl.Collator('ko-KR', { numeric: true });

/** 이름으로 찾고, 소속 정보는 같은 이름을 구분하는 데만 쓴다. */
export function MemberPicker({ title = '인도자 선택', selected = '', current, emptyLabel = '전체 인도자', recentIds = [], compact, queryKey, load, onSelect, onClose, anchor }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const [keyword, setKeyword] = useState('');
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(text.trim()), 180);
    return () => clearTimeout(timer);
  }, [text]);
  const query = useQuery({
    queryKey: [...queryKey, 'picker', keyword], queryFn: () => load(keyword), gcTime: 0, staleTime: 0,
    // 같은 명단의 검색어만 바뀌면 새 응답까지 이름으로 거른 행을 유지한다.
    // 마우스를 누르고 떼는 사이에 선택 버튼이 사라지지 않도록 한다.
    placeholderData: (rows, previous) => previous && previous.queryKey.length === queryKey.length + 2 &&
      queryKey.every((key, i) => key === previous.queryKey[i]) ? rows : undefined,
  });
  const term = normalize(useDeferredValue(text));
  const rows = query.data ?? [];
  const values = [...new Map(rows.map(row => [String(row.id), { ...row, id: String(row.id) }])).values()];
  if (current?.id && !values.some(row => row.id === current.id)) values.unshift(current);
  const found = values.filter(row => normalize(row.name).includes(term)).sort((a, b) =>
    collator.compare(a.group || '', b.group || '') || collator.compare(a.name, b.name) || collator.compare(a.id, b.id));
  const groups = Map.groupBy(found, row => row.group || '구역 미입력');
  const recent = term ? [] : recentIds.map(key => values.find(row => row.id === key)).filter(row => !!row).slice(0, 5);
  const choose = (row: MemberOption) => { onSelect(row); onClose(); };
  const choice = (row: MemberOption, shortcut = false) => <button key={row.id} type="button" title={shortcut ? row.detail : undefined}
    className={`btn member-picker-choice${shortcut ? ' small member-picker-shortcut' : ''}`} aria-pressed={row.id === selected} data-member={row.id || undefined}
    onMouseDown={event => {
      // 한글 조합 중 검색 칸이 먼저 흐려져 선택 행이 바뀌는 것을 막는다.
      if (event.button === 0 && document.activeElement === event.currentTarget.closest('dialog')?.querySelector('input[type=search]')) event.preventDefault();
    }}
    onClick={() => choose(row)}><span><strong>{row.name}</strong>{!shortcut && row.detail && <small>{row.detail}</small>}</span>
    {!shortcut && row.id === selected && <Icon name="check" />}</button>;
  function keys(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const choices = [...results.current!.querySelectorAll<HTMLElement>('.member-picker-choice')];
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); choices.find(item => item.dataset.member)?.focus(); }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step || !choices.length) return;
    event.preventDefault();
    const index = choices.indexOf(document.activeElement as HTMLElement);
    choices[index < 0 ? (step > 0 ? 0 : choices.length - 1) : (index + step + choices.length) % choices.length].focus();
  }
  return <Dialog onClose={onClose} anchor={anchor} labelledBy={id} className={`panel member-picker-dialog${compact ? ' member-picker-compact' : ''}`}>
      <header className="member-picker-head"><h3 id={id}>{title}</h3><button type="button" className="btn small" aria-label="선택 창 닫기" onClick={onClose}><Icon name="close" /></button></header>
      <input onKeyDown={keys} type="search" maxLength={100} autoComplete="off" data-autofocus placeholder="이름을 입력하세요" aria-label="이름 검색" value={text} onChange={event => setText(event.target.value)} />
      {query.error ? <><Notice kind="error">{errorMessage(query.error)}</Notice><Button onClick={() => void query.refetch()}>다시 조회</Button></>
        : <p className="muted member-picker-count" role="status">{query.isPending ? '명부를 불러오는 중입니다.'
          : `${found.length.toLocaleString('ko-KR')}명${rows.length >= 500 ? ' · 이름을 입력해 범위를 좁혀 주세요.' : ''}`}</p>}
      <div onKeyDown={keys} ref={results} className="member-picker-results" role="group" aria-label="구성원 선택 목록" aria-busy={query.isFetching}>
        {query.data && <>
          {emptyLabel && choice({ id: '', name: emptyLabel })}
          {recent.length > 0 && <section className="member-picker-recent"><h4>최근 배정한 담당자</h4><div>{recent.map(row => choice(row, true))}</div></section>}
          {[...groups].map(([group, members]) => <section key={group} className="member-picker-group"><h4>{group}</h4>{members.map(row => choice(row))}</section>)}
          {!found.length && <p className="muted">이름과 일치하는 구성원이 없습니다.</p>}
        </>}
      </div>
  </Dialog>;
}
