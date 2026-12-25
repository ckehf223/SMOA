import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { menuPath, searchMenus } from '../../lib/menu';
import type { MenuItem } from '../../types/auth';
import { Dialog } from '../ui/Dialog';
import { ProgramIcon } from '../ui/Icon';

export function ProgramFinder({ menus, recent, onChoose, onClose }: { menus: MenuItem[]; recent: string[]; onChoose: (id: string) => void; onClose: () => void }) {
  const id = useId(), results = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(''), [active, setActive] = useState(0);
  const filtered = searchMenus(menus, query);
  const recentItems = query.trim() ? [] : recent.map(key => filtered.find(item => item.programId === key)).filter(item => !!item);
  const options = [...recentItems, ...filtered.filter(item => !recentItems.includes(item))];
  function keys(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || !options.length) return;
    if (event.key === 'Enter') { event.preventDefault(); onChoose(options[active].programId); return; }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (active + step + options.length) % options.length;
    setActive(next);
    results.current?.querySelectorAll('[role=option]')[next]?.scrollIntoView({ block: 'nearest' });
  }
  const group = (label: string, items: MenuItem[], start: number) => items.length > 0 && <div className="program-finder-group" role="group" aria-label={label}>
    <div className="program-finder-group-label" aria-hidden="true">{label}</div>
    {items.map((item, index) => <button key={item.programId} type="button" role="option" id={`${id}-${start + index}`} tabIndex={-1} aria-selected={active === start + index}
      className="program-finder-choice" onClick={() => onChoose(item.programId)}><ProgramIcon id={item.programId} /><strong>{item.name}</strong>
      {item.group && <span>{menuPath(item.group).join(' / ')}</span>}</button>)}
  </div>;
  return <Dialog onClose={onClose} className="program-finder" labelledBy={id + '-title'}>
    <header className="program-finder-head"><h2 id={id + '-title'}>업무 메뉴 찾기</h2><button className="btn small" type="button" onClick={onClose}>닫기</button></header>
    <label className="program-finder-field" htmlFor={id + '-input'}>메뉴 또는 분류 이름</label>
    <input id={id + '-input'} className="program-finder-input" type="search" role="combobox" autoFocus autoComplete="off" aria-autocomplete="list" aria-expanded aria-controls={id + '-results'}
      aria-activedescendant={options.length ? `${id}-${active}` : undefined} placeholder="예: 전도일보, 콜링, 데이터현황" value={query}
      onChange={event => { setQuery(event.target.value); setActive(0); }} onKeyDown={keys} />
    <p className="program-finder-status muted" role="status" aria-live="polite">{filtered.length ? `${filtered.length}개 메뉴` : '일치하는 메뉴가 없습니다.'}</p>
    <div ref={results} id={id + '-results'} className="program-finder-results" role="listbox" aria-label="열 수 있는 업무 메뉴">
      {group('최근 열어본 메뉴', recentItems, 0)}
      {group(query.trim() ? '검색 결과' : '업무 메뉴', options.slice(recentItems.length), recentItems.length)}
    </div>
  </Dialog>;
}
