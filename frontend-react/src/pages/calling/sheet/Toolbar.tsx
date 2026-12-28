import { notionDateField, notionRuleFields, notionRuleOperators, readNotionRules, readNotionSorts } from '@legacy/calling-notion-preferences.js';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { errorMessage } from '../../../api/client';
import { Button, Field, Select } from '../../../components/ui/basic';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import { calendarPeriod } from '../../../lib/dates';
import { roundHeading, statuses, useSheet } from './context';
import { filterValueLabel, type FilterTarget } from './Filters';
import { canFilter, emptyValues, type ColumnFilters, type SheetQuery, type SheetValues, type SheetView } from './query';
import type { ViewOrder } from './useViewOrder';
import { moveView } from './viewOrder';

export interface ViewLibrary { readonly writable: boolean; list(): SheetView[]; refresh(): Promise<SheetView[]>; save(name: string, snapshot: unknown, key?: string): Promise<SheetView>; rename(key: string, name: string): Promise<SheetView>; remove(key: string): Promise<void> }
export interface ToolbarProps {
  order: ViewOrder;
  query: SheetQuery; view: SheetView; views: SheetView[]; library: ViewLibrary; columns: { key: string; label: string }[]; shownColumns: string[]; sortKeys: string[]; calendar: { weekStart: number; today: string }; total: number | null; canDelete: boolean; sheetTrash: boolean;
  openFilter: (target: FilterTarget) => void; chooseMember: (anchor: HTMLElement) => void; saveView: (name: string, asNew: boolean) => Promise<void>; changedViews: (key?: string) => void; setColumns: (keys: string[]) => void; settings: ReactNode; extra: ReactNode;
}
export const sortLabels: Record<string, string> = { id: '번호', foundDate: '찾기일', callStatus: '콜링 상태', callResult: '콜링 결과', targetName: '대상자', introducerName: '인도자', district: '구역', manpikConfirmedAt: '만픽 확정 날짜', createdAt: '등록일', updatedAt: '수정일' };
type Rule = { key: string; operator: string; value: string; valueTo?: string };
type Sort = { key: string; dir: string };
type Key = keyof SheetValues | 'member';
const filters: Record<string, readonly [string, ...Key[]]> = { foundDate: ['찾기일', 'foundFrom', 'foundTo'], introducerName: ['인도자', 'introducerName'], targetName: ['대상자', 'targetName'], callResultText: ['콜링 결과 포함', 'callResult'], manpik: ['만픽 확정 여부', 'manpik'], round: ['회차별 담당', 'roundCode', 'roundState'], member: ['콜링자', 'member'], phoneLast4: ['연락처 끝 4자리', 'phoneLast4'], createdFrom: ['등록일 시작', 'createdFrom'], trash: ['휴지통만 조회', 'trash'] };
const quick = ['foundDate', 'callResult', 'district', 'introducerName'], glyph = (key: string) => key === 'foundDate' || key === 'createdFrom' ? 'clock' : key === 'member' || key.startsWith('round-') ? 'people' : 'filter';
const rulesOf = (value: string) => readNotionRules(value) as { mode: string; conditions: Rule[] }, sortsOf = (value: string, allowed: string[]) => readNotionSorts(value, allowed) as Sort[];
const swap = <T,>(list: T[], a: number, b: number) => { const next = [...list]; [next[a], next[b]] = [next[b], next[a]]; return next; };

export function Action({ label, icon, compact, onClick, ...rest }: { label: string; icon?: string; compact?: boolean; onClick: (anchor: HTMLElement) => void; hidden?: boolean; disabled?: boolean; className?: string; 'aria-pressed'?: boolean; 'aria-expanded'?: boolean; title?: string }) {
  return <button type="button" aria-label={label} title={label} {...rest} className={('notion-action ' + (rest.className ?? '')).trim()} onClick={event => onClick(event.currentTarget)}>{icon && <Icon name={icon} />}{!compact && label}</button>;
}
type Opened = { kind: 'rules' | 'sorts' | 'add' | 'views' | 'order' | 'settings' | 'properties' | 'name' | 'rename' | 'copy' | 'remove'; anchor: HTMLElement } | { kind: 'filter'; key: string; anchor: HTMLElement };

/** 노션 시트의 보기 도구와 조건 표시줄. 조건은 적용을 눌러야 조회에 반영된다. */
export function useNotionToolbar(props: ToolbarProps) {
  const { query, view, views, library, columns, sortKeys, calendar, total, canDelete, sheetTrash, openFilter, chooseMember } = props, ctx = useSheet(), values = query.applied.query, filterColumns = query.applied.columns;
  const [open, setOpen] = useState<Opened | null>(null), [searching, setSearching] = useState(!!values.q), [text, setText] = useState(values.q), search = useRef<HTMLInputElement>(null), timer = useRef(0), close = () => setOpen(null);
  const lastSearch = useRef({ q: values.q, view: view.key });
  useEffect(() => {
    if (lastSearch.current.q === values.q && lastSearch.current.view === view.key) return;
    lastSearch.current = { q: values.q, view: view.key };
    setText(values.q);
    if (values.q) setSearching(true);
  }, [values.q, view.key]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (kind: Exclude<Opened['kind'], 'filter'>) => (anchor: HTMLElement) => setOpen({ kind, anchor });
  const find = (q: string) => { clearTimeout(timer.current); if (q.trim() !== values.q.trim()) query.set({ q }); };
  const toggleSearch = (next: boolean) => { setSearching(next); if (next) requestAnimationFrame(() => search.current?.focus()); else { setText(''); find(''); } };
  const edit = (key: string, anchor: HTMLElement) => key === 'member' ? chooseMember(anchor) : key === 'trash' ? query.set({ trash: !values.trash }) : setOpen({ kind: 'filter', key, anchor });
  const clear = (key: string) => key === 'member' ? query.setMember(null) : query.set(Object.fromEntries(filters[key].slice(1).map(name => [name, emptyValues[name as keyof SheetValues]])));
  const roundName = ctx.rounds.find(round => round.code === values.roundCode);
  const shown = (key: string): string => key === 'member' ? query.applied.member?.name ?? '' : key === 'trash' ? values.trash ? '사용' : '' : key === 'foundDate' ? !values.foundFrom && !values.foundTo ? '' : values.foundFrom === values.foundTo ? values.foundFrom : `${values.foundFrom} ~ ${values.foundTo}` : key === 'manpik' ? { any: '있음', none: '없음' }[values.manpik] ?? '' : key === 'round' ? values.roundCode ? `${roundName ? roundHeading(roundName) : values.roundCode} · ${values.roundState === 'none' ? '담당 없음' : '담당 있음'}` : '' : String(values[filters[key][1] as keyof SheetValues] ?? '').trim();
  const columnText = (key: string, rule?: ColumnFilters[string]) => !rule ? '' : view.key === 'unassigned' && key === 'district' && !rule.values.length && !rule.exclude ? '미지정' : rule.values.length === 1 && !rule.values[0] ? rule.exclude ? '비어 있지 않음' : '비어 있음' : (rule.values.map(value => filterValueLabel(ctx, key, value)).join(', ') || '선택 없음') + (rule.exclude ? ' 제외' : '');
  const labelOf = (key: string) => columns.find(column => column.key === key)?.label || key, dropColumn = (key: string) => query.setColumns(Object.fromEntries(Object.entries(filterColumns).filter(([other]) => other !== key)));
  const rules = rulesOf(values.rules), sorts = sortsOf(values.sortBy, sortKeys), custom = Object.keys(filters).filter(key => shown(key));
  const changed = custom.length || values.q || values.sort !== 'foundDate' || values.dir !== 'desc' || rules.conditions.length || sorts.length > 1 || JSON.stringify(filterColumns) !== JSON.stringify(view.columns ?? {});
  const chip = (id: string, label: string, value: string, onEdit: (anchor: HTMLElement) => void, onRemove?: () => void, icon = glyph(id)) => <span key={id + label} className="notion-chip" data-active={!!value}><button type="button" className="notion-action" aria-label={id === 'sort' ? `${label} · ${values.dir === 'desc' ? '내림차순' : '오름차순'} 정렬` : undefined} title={value ? `${label} · ${value}` : label} onClick={event => onEdit(event.currentTarget)}><Icon name={icon} /><span>{value ? `${label} · ${value}` : label}</span><Icon name="down" /></button>{value && onRemove && <Action compact icon="close" label={label + ' 필터 삭제'} onClick={onRemove} />}</span>;
  const keys = [...new Set([...(view.key === 'all' ? quick : view.key === 'unassigned' || view.key.startsWith('recall-') ? [] : ['foundDate']), ...custom, ...Object.keys(filterColumns)])];

  const tools = <div className="notion-tools" role="group" aria-label="데이터베이스 도구"><Action compact icon="down" label="보기 목록" onClick={show('views')} /><Action compact icon="filterLines" label="필터" aria-pressed={!!(custom.length || Object.keys(filterColumns).length || rules.conditions.length)} onClick={show('rules')} />
    <Action compact icon="sortArrows" className="notion-sort" label="정렬" title={`정렬 · ${sortLabels[values.sort] ?? values.sort} · ${values.dir === 'desc' ? '내림차순' : '오름차순'}`} onClick={show('sorts')} /><Action compact icon="search" label="검색" aria-expanded={searching} onClick={() => toggleSearch(!searching)} /><Action compact icon="sliders" label="보기 설정" disabled={total === null} onClick={show('settings')} />
    {library.writable && <Action icon="databaseTable" label="보기 저장" onClick={show('name')} />}{props.extra}</div>;
  const bar = <div className="notion-filter-bar">{searching && <div className="notion-search" role="search"><Icon name="search" /><input ref={search} type="search" maxLength={100} autoComplete="off" placeholder="검색어 입력…" aria-label="데이터베이스 검색" title="대상자, 연락처 끝 4자리, 인도자, 콜링자, 결과, 특이사항 등 검색" value={text}
      onChange={event => { const next = event.target.value; setText(next); clearTimeout(timer.current); if (!(event.nativeEvent as InputEvent).isComposing) timer.current = window.setTimeout(() => find(next), 280); }} onCompositionEnd={event => { const next = event.currentTarget.value; clearTimeout(timer.current); timer.current = window.setTimeout(() => find(next), 280); }}
      onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); find(text); } if (event.key === 'Escape') { event.preventDefault(); toggleSearch(false); } }} /><Action compact icon="close" label="검색 닫기" onClick={() => toggleSearch(false)} /></div>}
    <div className="notion-chips" role="group" aria-label="조회 조건">{chip('sort', sortLabels[values.sort] ?? values.sort, '', show('sorts'), undefined, values.dir === 'desc' ? 'down' : 'up')}{sorts.length > 1 && chip('multi-sort', '정렬', sorts.length + '개', show('sorts'), () => query.set({ sortBy: '' }), 'sortArrows')}
      {rules.conditions.length > 0 && chip('advanced', '고급 필터', `${rules.mode === 'and' ? '모두' : '하나 이상'} · ${rules.conditions.length}개`, show('rules'), () => query.set({ rules: '' }), 'filterLines')}
      {keys.flatMap(key => [filters[key] && (custom.includes(key) || !filterColumns[key]) && chip(key, filters[key][0], shown(key), anchor => edit(key, anchor), () => clear(key)), (filterColumns[key] || !filters[key]) && chip(key + '-values', labelOf(key), columnText(key, filterColumns[key]), anchor => openFilter({ key, label: labelOf(key), anchor }), () => dropColumn(key))])}
      <Action icon="plus" label="필터 추가" onClick={show('add')} />{changed ? <Action label="초기화" onClick={query.reset} /> : null}</div><span className="notion-count" role="status">{total === null ? '' : total.toLocaleString('ko-KR') + '건'}</span>
    {sheetTrash && <Button look="small" className="sheet-trash-toggle" aria-pressed={values.trash} onClick={() => query.set({ trash: !values.trash })}>{values.trash ? '휴지통 닫기' : '휴지통'}</Button>}</div>;

  const addOptions = (): PickerOption[] => [['고급 필터 (AND / OR)', 'filterLines', show('rules'), rules.conditions.length > 0], ...Object.entries(filters).filter(([key]) => key !== 'trash' || canDelete).map(([key, [label]]): PickerOption => [label, glyph(key), anchor => edit(key, anchor), !!shown(key)]), ...columns.filter(({ key }) => canFilter(key, true)).map(({ key, label }): PickerOption => [label + (filters[key] ? ' 값 선택' : ''), glyph(key), anchor => openFilter({ key, label, anchor }), !!filterColumns[key]])];
  const refreshViews = () => void Promise.all([library.refresh().then(() => props.changedViews()), props.order.refresh()])
    .catch(error => window.alert(errorMessage(error)));
  const viewOptions = (): PickerOption[] => [...views.map((item): PickerOption => [item.label, 'databaseTable', () => query.activate(item.key), item.key === view.key, item.key]), ['공용 보기 새로고침', 'databaseTable', refreshViews, false], ...(library.writable ? [['새 보기로 저장', 'plus', show('copy'), false], ...(view.custom ? [['보기 이름 변경', 'edit', show('rename'), false], ['현재 보기 삭제', 'close', show('remove'), false]] : [])] as PickerOption[] : [])];
  const orderAction = library.writable && open && <Action icon="sortArrows" label="보기 순서 변경" onClick={() => show('order')(open.anchor)} />;
  const dialog = !open ? null : open.kind === 'filter' ? <Popup title={filters[open.key][0]} anchor={open.anchor} onClose={close}><FilterForm field={open.key} {...{ query, calendar }} onClose={close} onClear={() => { close(); clear(open.key); }} /></Popup>
    : open.kind === 'rules' ? <Popup wide title="고급 필터" anchor={open.anchor} onClose={close}><RulesForm value={rules} onApply={next => { close(); query.set({ rules: next }); }} /></Popup>
    : open.kind === 'sorts' ? <Popup wide title="정렬" anchor={open.anchor} onClose={close}><SortForm allowed={sortKeys} value={sorts.length ? sorts : [{ key: values.sort, dir: values.dir }]} onApply={next => { close(); query.set({ sortBy: next.length ? JSON.stringify(next) : '', sort: next[0]?.key ?? 'foundDate', dir: next[0]?.dir ?? 'desc' }); }} onReset={() => { close(); query.set({ sortBy: '', sort: 'foundDate', dir: 'desc' }); }} /></Popup>
    : open.kind === 'add' || open.kind === 'views' ? <Popup key={open.kind} title={open.kind === 'add' ? '필터 추가' : '보기'} anchor={open.anchor} onClose={close}
      action={open.kind === 'views' && orderAction}>
      <Picker title={open.kind === 'add' ? '필터 추가' : '보기'} options={open.kind === 'add' ? addOptions() : viewOptions()} anchor={open.anchor} onPick={close} /></Popup>
    : open.kind === 'order' ? library.writable && <Popup title="보기 순서 변경" anchor={open.anchor} onClose={close}><ViewOrderForm views={views} view={view} order={props.order} onClose={close} /></Popup>
    : open.kind === 'settings' ? <Popup title="보기 설정" anchor={open.anchor} onClose={close}><div><Action icon="sliders" label="표시 속성" onClick={() => show('properties')(open.anchor)} />{orderAction}<div className="notion-settings" onChange={close} onClick={event => { if ((event.target as Element).closest('button')) close(); }}>{props.settings}</div></div></Popup>
    : open.kind === 'properties' ? <Popup title="표시 속성" anchor={open.anchor} onClose={close}><PropertyForm {...{ columns }} shown={props.shownColumns} onApply={keys => { props.setColumns(keys); close(); }} /></Popup>
    : open.kind === 'remove' ? <Popup title="보기 삭제" anchor={open.anchor} onClose={close}><SaveForm submit="삭제" danger onClose={close} run={async () => { await library.remove(view.key); props.changedViews('all'); }}><p>{view.label} 공용 보기를 삭제하시겠습니까?</p><small className="muted">이 자료실의 모든 사용자에게 적용됩니다. 콜링 자료는 보존됩니다.</small></SaveForm></Popup>
    : <Popup title={{ name: '보기 저장', copy: '새 보기로 저장', rename: '보기 이름 변경' }[open.kind]} anchor={open.anchor} onClose={close}><NameForm initial={open.kind === 'copy' ? view.label + ' 복사' : view.custom ? view.label : ''} onClose={close} run={async name => { if (open.kind === 'rename') { await library.rename(view.key, name); props.changedViews(); } else await props.saveView(name, open.kind === 'copy'); }} /></Popup>;
  return { tools, bar, dialog };
}

function Popup({ title, anchor, wide, action, onClose, children }: { title: string; anchor: HTMLElement; wide?: boolean; action?: ReactNode; onClose: () => void; children: ReactNode }) {
  return <Dialog key={title} anchor={anchor} backdropClose className={'notion-popup' + (wide ? ' notion-popup-wide' : '')} label={title} onClose={onClose}><div className="notion-popup-head"><strong>{title}</strong>{action}<Action compact icon="close" label="닫기" onClick={onClose} /></div>{children}</Dialog>;
}

function ViewOrderForm({ views, view, order, onClose }: Pick<ToolbarProps, 'views' | 'view' | 'order'> & { onClose: () => void }) {
  const [key, setKey] = useState(view.key), [to, setTo] = useState(views.indexOf(view));
  const [reset, setReset] = useState(false), [error, setError] = useState('');
  const keys = views.map(item => item.key), from = keys.indexOf(key), others = views.filter(item => item.key !== key);
  const places = views.map((_, index) => [index, (index + 1) + '번째 · ' +
    (index === 0 ? '맨 앞' : index === others.length ? '맨 뒤' : others[index].label + ' 앞')] as const);
  const disabled = order.busy || (!reset && (from < 0 || from === to || to >= views.length));
  const submit = async () => {
    if (disabled) return;
    setError('');
    try { await order.save(reset ? [] : moveView(keys, key, to)); onClose(); }
    catch (failure) { setError(errorMessage(failure)); }
  };
  return <form className="notion-filter-form notion-view-order" onSubmit={submitted(submit)} aria-busy={order.busy}>
    <small className="muted">이 자료실의 모든 사용자에게 적용됩니다. 콜링시트와 콜링 배분하기의 순서가 함께 바뀝니다.</small>
    {reset ? <p>모든 보기를 기본 순서로 되돌릴까요? 저장한 보기와 필터는 유지됩니다.</p> : <>
      <Field label="이동할 보기"><Select data-autofocus="" value={key} disabled={order.busy}
        options={views.map((item, index) => [item.key, (index + 1) + '. ' + item.label] as const)}
        onValue={value => { setKey(value); setTo(keys.indexOf(value)); }} /></Field>
      <Field label="이동할 위치"><Select value={String(to)} disabled={order.busy} onValue={value => setTo(Number(value))} options={places} /></Field>
    </>}
    {error && <small className="notion-warning" role="alert">{error}</small>}
    <div className="notion-filter-footer">
      {order.keys.length > 0 && !reset && <Action label="기본 순서로" disabled={order.busy} onClick={() => setReset(true)} />}
      <Action label="취소" disabled={order.busy} onClick={onClose} />
      <Submit busy={disabled}>{reset ? '되돌리기' : '이동'}</Submit>
    </div>
  </form>;
}
type PickerOption = [label: string, icon: string, pick: (anchor: HTMLElement) => void, active: boolean, key?: string];
function Picker({ title, options, anchor, onPick }: { title: string; options: PickerOption[]; anchor: HTMLElement; onPick: () => void }) {
  const [text, setText] = useState(''), list = useRef<HTMLDivElement>(null), found = options.filter(([label]) => label.toLocaleLowerCase().includes(text.trim().toLocaleLowerCase()));
  const first = () => list.current?.querySelector('button');
  return <div className="notion-choices"><input data-autofocus="" type="search" autoComplete="off" placeholder={title + ' 검색'} aria-label={title + ' 검색'} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') first()?.click(); if (event.key === 'ArrowDown') first()?.focus(); }} />
    <div ref={list} className="notion-options">{found.map(([label, icon, pick, active, key]) => <button key={key ?? label} type="button" className="notion-action" onClick={() => { onPick(); pick(anchor); }}><Icon name={icon} />{label}{active && <Icon name="check" />}</button>)}{!found.length && <small className="muted">검색 결과가 없습니다.</small>}</div></div>;
}
const submitted = (run: () => void) => (event: FormEvent) => { event.preventDefault(); event.stopPropagation(); run(); };
const Submit = ({ children, danger, busy }: { children: ReactNode; danger?: boolean; busy?: boolean }) => <button type="submit" className={'btn small ' + (danger ? 'danger' : 'primary')} disabled={busy}>{children}</button>;

function FilterForm({ field, query, calendar, onClose, onClear }: { field: string; query: SheetQuery; calendar: ToolbarProps['calendar']; onClose: () => void; onClear: () => void }) {
  const { rounds } = useSheet(), [label, ...names] = filters[field], [draft, setDraft] = useState(() => ({ ...query.applied.query })), [warning, setWarning] = useState('');
  const commit = (next: Partial<SheetValues>) => { onClose(); query.set(Object.fromEntries(names.map(name => [name, { ...draft, ...next }[name as keyof SheetValues]]))); };
  const text = (name: 'foundFrom' | 'foundTo' | 'createdFrom' | 'targetName' | 'introducerName' | 'callResult' | 'phoneLast4' | 'manpik' | 'roundCode' | 'roundState', title: string) => { const set = (value: string) => setDraft({ ...draft, [name]: value }); return <Field key={name} label={title}>{name === 'foundFrom' || name === 'foundTo' || name === 'createdFrom' ? <DateInput label={title} value={draft[name]} onChange={set} />
    : name === 'manpik' ? <Select value={draft.manpik} onValue={set} options={[['', '전체'], ['any', '있음'], ['none', '없음']]} /> : name === 'roundCode' ? <Select value={draft.roundCode} onValue={set} options={[['', '전체'], ...rounds.map(round => [round.code, roundHeading(round)] as const)]} /> : name === 'roundState' ? <Select value={draft.roundState} onValue={set} options={[['has', '담당 있음'], ['none', '담당 없음']]} />
      : <input data-autofocus="" type="text" autoComplete="off" value={draft[name]} maxLength={name === 'phoneLast4' ? 4 : 100} inputMode={name === 'phoneLast4' ? 'numeric' : undefined} pattern={name === 'phoneLast4' ? '[0-9]{4}' : undefined} onChange={event => set(event.target.value)} />}</Field>; };
  const titles: Record<string, string> = { foundFrom: '시작일', foundTo: '종료일', roundCode: '회차', roundState: '담당 여부', targetName: '다음 포함', introducerName: '다음 포함' };
  return <form className="notion-filter-form" onSubmit={submitted(() => field === 'foundDate' && draft.foundTo && draft.foundFrom > draft.foundTo ? setWarning('종료일은 시작일과 같거나 이후여야 합니다.') : commit({}))}>{names.map(name => text(name as 'targetName', titles[name] ?? label))}{warning && <small role="alert" className="notion-warning">{warning}</small>}
    {field === 'foundDate' && <div className="notion-periods">{([['yesterday', '어제'], ['today', '오늘'], ['week', '금주'], ['all', '전체 기간']] as const).map(([kind, name]) => <Action key={kind} label={name} onClick={() => { const [foundFrom, foundTo] = calendarPeriod(kind, calendar.weekStart, calendar.today); commit({ foundFrom, foundTo }); }} />)}</div>}
    <div className="notion-filter-footer"><Action label="필터 삭제" onClick={onClear} /><Submit>적용</Submit></div></form>;
}
function RulesForm({ value, onApply }: { value: { mode: string; conditions: Rule[] }; onApply: (rules: string) => void }) {
  const { districts } = useSheet(), [mode, setMode] = useState(value.mode), [rows, setRows] = useState(value.conditions), [warning, setWarning] = useState('');
  const patch = (index: number, next: Partial<Rule>) => setRows(rows.map((row, at) => at === index ? { ...row, ...next } : row)), blank = (row: Rule) => row.operator === 'empty' || row.operator === 'notEmpty', operators = (key: string) => notionRuleOperators(key) as [string, string][];
  function setKey(index: number, key: string) { const row = rows[index]; patch(index, { key, ...(notionDateField(row.key) !== notionDateField(key) ? { value: '', valueTo: undefined } : {}), operator: operators(key).some(([operator]) => operator === row.operator) ? row.operator : 'is' }); }
  function apply() {
    if (rows.some(row => !blank(row) && !row.value.trim() || row.operator === 'between' && !row.valueTo)) return setWarning('조건의 값을 모두 입력해 주세요.');
    if (rows.some(row => row.operator === 'between' && row.value > row.valueTo!)) return setWarning('기간의 종료일은 시작일과 같거나 이후여야 합니다.');
    onApply(rows.length ? JSON.stringify({ mode, conditions: rows.map(row => ({ key: row.key, operator: row.operator, value: blank(row) ? '' : row.value, ...(row.operator === 'between' ? { valueTo: row.valueTo } : {}) })) }) : '');
  }
  return <form className="notion-rule-editor" onSubmit={submitted(apply)}><Field label="조건 결합"><Select aria-label="조건 결합 방식" value={mode} onValue={setMode} options={[['and', '모든 조건 충족 (AND)'], ['or', '하나 이상 충족 (OR)']]} /></Field><div className="notion-rule-list">{rows.map((row, index) => { const name = `조건 ${index + 1}`, set = (next: string) => patch(index, { value: next }), exact = row.operator === 'is' || row.operator === 'isNot';
    return <div key={index} className="notion-rule-row"><span className="notion-rule-number">{index + 1}</span><Select aria-label={name + ' 속성'} value={row.key} onValue={key => setKey(index, key)} options={notionRuleFields.map(([key, label]) => [key, label] as const)} /><Select aria-label={name + ' 비교'} value={row.operator} onValue={operator => patch(index, { operator })} options={operators(row.key)} />
      {!blank(row) && (exact && (row.key === 'district' || row.key === 'callStatus') ? <Select aria-label={name + ' 값'} value={row.value} onValue={set} options={[['', '전체'], ...(row.key === 'district' ? districts : statuses)]} /> : notionDateField(row.key) ? <DateInput label={name + ' 값'} value={row.value} onChange={set} /> : <input type="text" aria-label={name + ' 값'} maxLength={row.key === 'phone' ? 4 : 200} placeholder={row.key === 'phone' ? '끝 4자리' : '값 입력'} autoComplete="off" value={row.value} onChange={event => set(event.target.value)} />)}
      {row.operator === 'between' && <DateInput label={name + ' 종료일'} value={row.valueTo ?? ''} onChange={valueTo => patch(index, { valueTo })} />}<Action compact icon="close" label={name + ' 삭제'} onClick={() => setRows(rows.filter((_, at) => at !== index))} /></div>; })}{!rows.length && <p className="muted">조건을 추가하면 현재 보기의 열 필터와 함께 적용합니다.</p>}</div>
    <Action icon="plus" label="조건 추가" disabled={rows.length >= 20} onClick={() => setRows([...rows, { key: 'targetName', operator: 'contains', value: '' }])} /><small className="muted">회차 담당자 조건은 담당자 이름만 비교합니다. 결과입력 버튼의 결과는 포함하지 않습니다.</small>{warning && <small className="notion-warning" role="alert">{warning}</small>}
    <div className="notion-filter-footer"><Action label="모든 고급 조건 삭제" onClick={() => onApply('')} /><Submit>필터 적용</Submit></div></form>;
}
function SortForm({ value, allowed, onApply, onReset }: { value: Sort[]; allowed: string[]; onApply: (sorts: Sort[]) => void; onReset: () => void }) {
  const [rows, setRows] = useState(value), [warning, setWarning] = useState(''), patch = (index: number, next: Partial<Sort>) => setRows(rows.map((row, at) => at === index ? { ...row, ...next } : row)), spare = allowed.find(key => !rows.some(row => row.key === key));
  return <form className="notion-rule-editor" onSubmit={submitted(() => new Set(rows.map(row => row.key)).size !== rows.length ? setWarning('같은 속성을 중복 정렬할 수 없습니다.') : onApply(rows))}><p className="muted">위에서부터 순서대로 정렬합니다. 최대 3개 속성을 선택할 수 있습니다.</p><div className="notion-sort-list">{rows.map((row, index) => <div key={index} className="notion-sort-row"><span>{index + 1}순위</span><Select aria-label={`정렬 ${index + 1} 속성`} value={row.key} onValue={key => patch(index, { key })} options={allowed.map(key => [key, sortLabels[key] ?? key] as const)} /><Select aria-label={`정렬 ${index + 1} 방향`} value={row.dir} onValue={dir => patch(index, { dir })} options={[['asc', '오름차순'], ['desc', '내림차순']]} />
    <Action compact icon="up" label={`정렬 ${index + 1} 위로`} onClick={() => { if (index) setRows(swap(rows, index - 1, index)); }} /><Action compact icon="close" label={`정렬 ${index + 1} 삭제`} onClick={() => setRows(rows.filter((_, at) => at !== index))} /></div>)}</div><Action icon="plus" label="정렬 추가" disabled={rows.length >= 3 || !spare} onClick={() => setRows([...rows, { key: spare!, dir: 'asc' }])} />{warning && <small className="notion-warning" role="alert">{warning}</small>}
    <div className="notion-filter-footer"><Action label="기본 정렬" onClick={onReset} /><Submit>정렬 적용</Submit></div></form>;
}
function PropertyForm({ columns, shown, onApply }: { columns: { key: string; label: string }[]; shown: string[]; onApply: (keys: string[]) => void }) {
  const [order, setOrder] = useState(() => [...shown, ...columns.map(column => column.key).filter(key => !shown.includes(key))]), [visible, setVisible] = useState(() => new Set([...shown, 'targetName'])), list = order.filter(key => columns.some(column => column.key === key));
  return <form className="notion-property-editor" onSubmit={submitted(() => onApply(list.filter(key => visible.has(key))))}><small className="muted">속성을 숨기거나 순서를 바꿉니다. 공용 보기를 저장하면 다른 사용자도 이 구성을 사용할 수 있습니다.</small><div className="notion-property-list">{list.map((key, index) => { const label = columns.find(column => column.key === key)!.label; return <div key={key} className="notion-property-row"><label><input type="checkbox" checked={visible.has(key)} disabled={key === 'targetName'} onChange={event => { const next = new Set(visible); if (event.target.checked) next.add(key); else next.delete(key); setVisible(next); }} /><span>{label}</span></label><Action compact icon="up" label={label + ' 위로'} disabled={!index} onClick={() => setOrder(swap(list, index - 1, index))} /><Action compact icon="down" label={label + ' 아래로'} disabled={index === list.length - 1} onClick={() => setOrder(swap(list, index, index + 1))} /></div>; })}</div>
    <div className="notion-filter-footer"><Action label="모두 표시" onClick={() => setVisible(new Set(columns.map(column => column.key)))} /><Submit>속성 적용</Submit></div></form>;
}
function SaveForm({ submit, danger, run, onClose, children }: { submit: string; danger?: boolean; run: () => Promise<void>; onClose: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save() { if (busy) return; setBusy(true); setError(''); try { await run(); onClose(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); } }
  return <form className="notion-filter-form" aria-busy={busy} onSubmit={submitted(() => void save())}>{children}{error && <small className="notion-warning" role="alert">{error}</small>}<div className="notion-filter-footer"><Action label="취소" disabled={busy} onClick={onClose} /><Submit danger={danger} busy={busy}>{submit}</Submit></div></form>;
}
function NameForm({ initial, run, onClose }: { initial: string; run: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  return <SaveForm submit="저장" onClose={onClose} run={() => run(name)}><Field label="보기 이름"><input data-autofocus="" type="text" maxLength={50} required autoComplete="off" value={name} onChange={event => setName(event.target.value)} /></Field><small className="muted">현재 필터·정렬·표시열을 자료실 공용 보기로 저장합니다. 다른 사용자와 기기에서도 사용할 수 있습니다.</small></SaveForm>;
}
