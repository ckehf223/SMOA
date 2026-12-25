import { useState, type ReactNode } from 'react';
import { Icon } from '../components/ui/Icon';
import { MemberPicker, type MemberOption } from '../components/ui/MemberPicker';
import { Field, Select, type Option } from '../components/ui/basic';
import { calendarPeriod, normalizeDay } from '../lib/dates';
import { districtKey, splitDistrict } from '../lib/districts';
import { queryString } from '../lib/query';
import type { District } from '../types/common';
import type { Choice, FilterOptions } from '../types/performance';

/** 통계 화면이 함께 쓰는 조회 조건. classification 은 분류2 코드다. */
export type Scope = {
  from: string; to: string; district: string; className: string; employment: string; classification: string; member: string;
  ageFrom: string; ageTo: string; ageUnknown: string;
};
export const emptyScope: Scope = { from: '', to: '', district: '', className: '', employment: '', classification: '', member: '', ageFrom: '', ageTo: '', ageUnknown: '' };
export const currentWeek = (weekStart?: number) => { const [from, to] = calendarPeriod('week', weekStart); return { from, to }; };
export const districtChoices = (districts: District[]): Option[] => districts.map(row => [districtKey(row), row.name || [row.regionName || row.regionCode, row.districtName || row.districtCode].join(' / ')] as const);

/** 다른 메뉴에서 넘어온 주소 조건 중 목록에 있는 값만 받아들인다. */
export function scopeFromUrl(query: URLSearchParams, districts: District[], options: FilterOptions): Partial<Scope> {
  const scope: Partial<Scope> = {};
  const day = (name: string) => { const raw = query.get(name) ?? ''; return normalizeDay(raw) === raw ? raw : ''; };
  const from = day('from'), to = day('to');
  if (from && to && from <= to) Object.assign(scope, { from, to });
  else if (query.get('allPeriod') === 'true' && !(from && to)) Object.assign(scope, { from, to });
  const region = query.get('regionCode'), district = query.get('districtCode');
  if (region && district && districts.some(row => row.regionCode === region && row.districtCode === district)) scope.district = JSON.stringify([region, district]);
  const rawJob = query.get('employment');
  const job = rawJob === '0' || rawJob === '__unlinked__' ? '__unclassified__' : rawJob;
  if (job && (job === '__unclassified__' || options.employments.some(row => row.value === job))) scope.employment = job;
  const kind = query.get('classification2');
  if (kind === 'all') scope.classification = '';
  else if (kind) { const option = options.classifications.find(row => row.value === kind || row.label === kind); if (option) scope.classification = option.value; }
  const name = query.get('className');
  if (name === '__unclassified__') scope.className = name;
  else if (name) { const option = options.classes.find(row => row.value === name || row.label === name || (/^[123]$/.test(name) && row.value === name + 'B')); if (option) scope.className = option.value; }
  for (const key of ['ageFrom', 'ageTo'] as const) { const raw = query.get(key) ?? ''; if (/^\d{1,3}$/.test(raw) && Number(raw) <= 120) scope[key] = raw; }
  if (query.get('ageUnknown') === 'true') { scope.ageUnknown = 'true'; delete scope.ageFrom; delete scope.ageTo; }
  const member = query.get('member');
  if (member && options.members?.some(row => row.value === member)) scope.member = member;
  return scope;
}

export function ageProblem({ ageFrom = '', ageTo = '', ageUnknown }: Partial<Scope>): string {
  if (ageUnknown) return '';
  for (const age of [ageFrom, ageTo]) if (age && (!/^\d{1,3}$/.test(age) || Number(age) > 120)) return '나이는 0~120 사이의 정수로 입력해 주세요.';
  return ageFrom && ageTo && Number(ageFrom) > Number(ageTo) ? '최대 나이는 최소 나이와 같거나 커야 합니다.' : '';
}
export function scopeProblem(scope: Partial<Scope>): string {
  return scope.from && scope.to && scope.from > scope.to ? '시작일은 종료일 이전으로 선택해 주세요.' : ageProblem(scope);
}

export const ageParams = ({ ageFrom = '', ageTo = '', ageUnknown = '' }: Partial<Scope>) => ageUnknown ? { ageUnknown: 'true' } : { ageFrom, ageTo };
export function scopeParams(scope: Partial<Scope>, names: { classification?: string; member?: string } = {}) {
  const { from = '', to = '', district = '', className, employment, classification, member } = scope;
  return { ...(!from || !to ? { allPeriod: 'true' } : {}), from, to, className, employment, [names.classification ?? 'classification']: classification,
    [names.member ?? 'member']: member, ...splitDistrict(district), ...ageParams(scope) };
}
export const scopeQuery = (scope: Partial<Scope>, names?: Parameters<typeof scopeParams>[1]) => queryString(scopeParams(scope, names));

const choices = (items: Choice[], all: string): Option[] => [['', all], ...items.map(({ value, label }) => [value, label] as const), ['__unclassified__', '미입력']];
function kinds(options: FilterOptions) {
  const road = options.classifications.find(item => item.label === '노방')?.value || '노방';
  return options.classifications.some(item => item.value === road) ? options.classifications : [...options.classifications, { value: road, label: '노방' }];
}
export const labelOf = (items: Choice[], value: string) => items.find(item => item.value === value)?.label ?? ({ __unclassified__: '미입력', __unlinked__: '미입력' } as Record<string, string>)[value] ?? value;

export function membersInScope(scope: Partial<Scope>, options: FilterOptions, districts: District[]): MemberOption[] {
  const names = new Map(districts.map(row => [districtKey(row), row.name ?? '']));
  return options.members.filter(row => (!scope.district || scope.district === districtKey(row))
    && (!scope.className || (row.className || '__unclassified__') === scope.className)
    && (!scope.employment || (row.employment || '__unclassified__') === scope.employment))
    .map(row => { const area = names.get(districtKey(row)); return { id: row.value, name: row.label, group: area || '구역 미입력',
      detail: [area, row.className && (options.classes.find(item => item.value === row.className)?.label || row.className)].filter(Boolean).join(' · ') }; });
}

export function MemberField({ label = '인도자', value, members, onChange }: { label?: string; value: string; members: MemberOption[]; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const current = members.find(row => row.id === value), caption = current ? `${current.name} · ${current.group}` : `전체 ${label}`;
  return <div className="field" role="group" aria-label={label}><span className="field-label">{label}</span>
    <button type="button" className="btn member-picker-control" aria-haspopup="dialog" aria-label={`${label} 선택 · ${caption}`} onClick={() => setOpen(true)}><span>{caption}</span><Icon name="search" /></button>
    {open && <MemberPicker title={`${label} 선택`} emptyLabel={`전체 ${label}`} selected={value} queryKey={['scope-members', label, members.length, members[0]?.id, members.at(-1)?.id]}
      load={async () => members} onSelect={row => onChange(row.id)} onClose={() => setOpen(false)} />}</div>;
}

type Change = (patch: Partial<Scope>) => void;
/** 구역·반·직업구분·분류2·인도자. 소속을 바꾸면 그 소속에 없는 인도자 선택은 해제한다. */
export function ScopeSelects({ scope, onChange, options, districts, member, children, only }: { /** 분류2를 다른 자리에 두는 화면에서 나눠 그린다. */ only?: 'classification' | 'others'; scope: Scope; onChange: Change; options: FilterOptions; districts: District[]; member?: string; children?: ReactNode }) {
  const change: Change = patch => {
    const next = { ...scope, ...patch };
    if (next.member && !membersInScope(next, options, districts).some(row => row.id === next.member)) patch = { ...patch, member: '' };
    onChange(patch);
  };
  const picker = member && <MemberField label={member} value={scope.member} members={membersInScope(scope, options, districts)} onChange={id => change({ member: id })} />;
  const classification = <Field label="분류2"><Select value={scope.classification} options={choices(kinds(options), '전체 분류')} onValue={value => change({ classification: value })} /></Field>;
  if (only === 'classification') return classification;
  return <>
    <Field label="구역"><Select value={scope.district} options={[['', '전체 구역'], ...districtChoices(districts)]} onValue={district => change({ district })} /></Field>{only && picker}
    <Field label="반"><Select value={scope.className} options={choices(options.classes, '전체 반')} onValue={className => change({ className })} /></Field>
    <Field label={only ? '직업 구분' : '직업구분'}><Select value={scope.employment} options={choices(options.employments, '전체 직업구분')} onValue={employment => change({ employment })} /></Field>
    {!only && <>{classification}{picker}</>}
    {children}</>;
}

export function AgeFilter({ scope, onChange, commit }: { scope: Pick<Scope, 'ageFrom' | 'ageTo' | 'ageUnknown'>; onChange: Change; commit?: Change }) {
  const age = (key: 'ageFrom' | 'ageTo', placeholder: string, label: string) => <input type="number" min={0} max={120} step={1} placeholder={placeholder} aria-label={label}
    disabled={!!scope.ageUnknown} value={scope[key]} onChange={event => onChange({ [key]: event.target.value })} onBlur={() => commit?.({})} />;
  return <fieldset className="report-age-filter"><legend>대상자 나이</legend>
    <div className="report-age-range">{age('ageFrom', '최소', '대상자 최소 나이')}<span aria-hidden="true">~</span>{age('ageTo', '최대', '대상자 최대 나이')}</div>
    <label><input type="checkbox" checked={!!scope.ageUnknown} onChange={event => (commit ?? onChange)(event.target.checked ? { ageUnknown: 'true', ageFrom: '', ageTo: '' } : { ageUnknown: '' })} />나이 미상만</label>
    <small className="muted">찾기·단계 실적에 적용 · 활동시간·명부 인원은 전체 기준</small></fieldset>;
}
