import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useEffect, useId, useState } from 'react';
import { api, errorMessage } from '../../../api/client';
import { Button, Select } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import type { Row } from '../../../types/common';
import { statusLabel, useSheet, type SheetContext } from './context';
import { canFilter, toParams, type ColumnFilters } from './query';
import { statusValue } from './store';

export interface FilterTarget { key: string; label: string; anchor: HTMLElement }
export function filterValueLabel({ districts, notion }: Pick<SheetContext, 'districts' | 'notion'>, key: string, value: string) {
  return !value ? '(빈칸)' : key === 'district' ? districts.find(([id]) => id === value)?.[1] || value.replace('\u001f', ' · ') : key === 'callStatus' ? notion && statusValue(value) === 'NEW' ? '0차' : statusLabel(value) : key === 'phone' ? '끝 ' + value : value;
}
const glyphs: Record<string, string> = { callStatus: 'sum', foundDate: 'calendar', callResult: 'enumChoice', targetName: 'file', district: 'sum', sexCode: 'enumChoice', ageText: 'number', preferredPlace: 'enumChoice', consultTopic: 'enumChoice', manpikConfirmedAt: 'calendar' };
export function FilterButton({ field, label, active, notion, onOpen }: { field: string; label: string; active: boolean; notion: boolean; onOpen: (target: FilterTarget) => void }) {
  if (!canFilter(field, notion)) return null;
  return <button type="button" className="calling-sheet-column-filter" data-column-filter-key={field} aria-label={label + ' 필터'} aria-haspopup="dialog" aria-pressed={active} title={label + (active ? ' · 필터 적용 중' : ' 필터')} onClick={event => { event.stopPropagation(); onOpen({ key: field, label, anchor: event.currentTarget }); }}>{notion && !active && <Icon name={glyphs[field] ?? (field.startsWith('round-') ? 'people' : 'textLines')} />}<Icon name="filter" /></button>;
}
export function FilterSummary({ columns, labels, onChange }: { columns: ColumnFilters; labels: Map<string, string>; onChange: (columns: ColumnFilters) => void }) {
  const entries = Object.entries(columns);
  if (!entries.length) return null;
  return <div className="calling-sheet-filter-summary" aria-label="적용 중인 열 필터">{entries.map(([key, value]) => <Button key={key} look="small" onClick={() => onChange(Object.fromEntries(entries.filter(([other]) => other !== key)))}>{labels.get(key) || key} · {value.values.length}개 {value.exclude ? '제외' : '선택'} ×</Button>)}<Button look="small" onClick={() => onChange({})}>열 필터 전체 해제</Button></div>;
}

interface Props { target: FilterTarget; columns: ColumnFilters; query: Row; firstSearch: string; onChange: (columns: ColumnFilters) => void; onClose: () => void }
/** 다른 조회 조건에 맞는 값과 건수를 보여주고 포함·제외를 고른다. 적용을 누르기 전에는 조회 조건을 바꾸지 않는다. */
export function FilterMenu({ target: { key, label, anchor }, columns, query, firstSearch, onChange, onClose }: Props) {
  const ctx = useSheet(), { notion, base } = ctx, id = useId(), current = columns[key], byLabel = notion && (key === 'district' || key === 'callStatus');
  const [exclude, setExclude] = useState(current ? current.exclude : !notion), [chosen, setChosen] = useState(() => new Set(current?.values ?? [])), [search, setSearch] = useState(byLabel && current && !current.exclude && !current.values.length ? firstSearch : ''), [sent, setSent] = useState(''), [complete, setComplete] = useState<{ value: string; count: number }[] | null>(null), [error, setError] = useState('');
  const [mode, setMode] = useState(chosen.size === 1 && chosen.has('') ? exclude ? 'filled' : 'empty' : exclude ? 'isNot' : byLabel && !chosen.size ? 'contains' : 'is');
  useEffect(() => { if (byLabel || complete) return; const timer = setTimeout(() => setSent(search.trim()), 200); return () => clearTimeout(timer); }, [search, byLabel, complete]);
  const values = useQuery({ queryKey: ['calling-column-values', base, key, sent, toParams(query).toString()], gcTime: 0, enabled: !complete || !sent, queryFn: ({ signal }) => api.get<Row>(`${base}/column-values?${toParams({ ...query, column: key, valueSearch: sent })}`, { signal }) });
  if (!byLabel && !sent && values.data && !values.data.truncated && values.data.items !== complete) setComplete(values.data.items);
  const name = (value: string) => filterValueLabel(ctx, key, value), term = useDeferredValue(search).trim().toLocaleLowerCase(), blank = notion && (mode === 'empty' || mode === 'filled'), contains = notion && mode === 'contains';
  // 전체 값을 한 번 받았으면 이 창 안에서 바로 찾는다. 창을 다시 열면 건수를 새로 읽는다.
  let items: { value: string; count: number }[] = complete ? complete.filter(item => item.value.toLocaleLowerCase().includes(term)) : [...values.data?.items ?? []];
  if (notion && values.data && (byLabel || !(complete ? term : sent))) for (const value of chosen) if (!items.some(item => item.value === value)) items.unshift({ value, count: 0 });
  if (byLabel) items = items.filter(({ value }) => name(value).toLocaleLowerCase().includes(term));
  const matching = contains ? new Set(term ? items.map(item => item.value) : []) : chosen, inverted = !notion && exclude;
  function toggle(value: string, on: boolean) {
    const next = new Set(matching);
    if (on !== inverted) next.add(value); else next.delete(value);
    if (contains) setMode('is');
    setChosen(next);
  }
  function pickMode(next: string) {
    const wasBlank = blank, nowBlank = next === 'empty' || next === 'filled';
    setMode(next); setExclude(next === 'isNot' || next === 'filled');
    setChosen(nowBlank ? new Set(['']) : wasBlank ? new Set() : contains ? matching : chosen);
  }
  function apply() {
    const next = { exclude, values: [...matching] }, all = (notion || exclude) && !matching.size && !(contains && search.trim()), rest = Object.fromEntries(Object.entries(columns).filter(([other]) => other !== key)), result = all ? rest : { ...rest, [key]: next };
    if (matching.size > 200 || toParams({ ...query, columns: JSON.stringify(result) }).toString().length > 6000) { setError('선택한 값이 너무 많습니다. 선택 범위를 줄여 주세요.'); return; }
    onClose(); onChange(result);
  }
  const selection = error || (contains ? search.trim() ? `일치하는 값 ${matching.size}개` : '검색어를 입력하면 일치하는 값을 모두 선택합니다.' : notion && !matching.size ? '선택하지 않으면 전체 값이 표시됩니다.' : exclude ? matching.size ? `${matching.size}개 값 제외` : '전체 값 선택' : `${matching.size}개 값 선택`);
  return <Dialog anchor={anchor} backdropClose className="calling-sheet-filter-menu" labelledBy={id} onClose={onClose}><div className="calling-sheet-filter-menu-head"><h3 id={id}>{label} 필터</h3><Button look="small" onClick={onClose}>닫기</Button></div>
    {key === 'phone' ? <p className="muted">연락처는 끝 4자리로 필터링합니다.</p> : key.startsWith('round-') && <p className="muted">이 차수의 현재 담당자로 필터링합니다.</p>}
    {notion && <Select aria-label={label + ' 조건'} value={mode} onValue={pickMode} options={[...(byLabel ? [['contains', '다음 포함'] as const] : []), ['is', '다음 중 하나와 일치'], ['isNot', '다음 모두 제외'], ['empty', '비어 있음'], ['filled', '비어 있지 않음']]} />}
    {!blank && <><input data-autofocus="" type="search" maxLength={100} autoComplete="off" placeholder="값 검색" aria-label={label + ' 필터 값 검색'} value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (byLabel && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); apply(); } }} />
      {!notion && <div className="row calling-sheet-filter-choices"><Button look="small" onClick={() => { setExclude(true); setChosen(new Set()); }}>전체 선택</Button><Button look="small" onClick={() => { setExclude(false); setChosen(new Set()); }}>전체 해제</Button></div>}
      <p className="muted calling-sheet-filter-selection" role="status">{selection}</p><p className="muted" role="status">{values.error ? errorMessage(values.error) : values.isPending ? '전체 조회 결과에서 값을 불러오는 중…' : values.data?.truncated && !byLabel ? '일부 값만 표시됩니다. 검색어로 원하는 값을 찾아주세요.' : items.length ? '값 옆의 숫자는 다른 조회 조건에 맞는 건수입니다.' : '조건에 맞는 값이 없습니다.'}</p>
      <div className="calling-sheet-filter-values" aria-busy={values.isFetching}>{values.error ? <Button look="small" onClick={() => void values.refetch()}>다시 불러오기</Button> : items.map(({ value, count }) => <label key={value} className="calling-sheet-filter-value" title={name(value)}><input type="checkbox" checked={matching.has(value) !== inverted} onChange={event => toggle(value, event.target.checked)} /><span>{name(value)}</span><small className="muted">{Number(count).toLocaleString('ko-KR')}</small></label>)}</div></>}
    <div className="row calling-sheet-filter-menu-actions"><Button look="small" onClick={() => { onClose(); onChange(Object.fromEntries(Object.entries(columns).filter(([other]) => other !== key))); }}>이 열 필터 해제</Button><Button look="small primary" disabled={!values.data} onClick={apply}>적용</Button></div></Dialog>;
}
