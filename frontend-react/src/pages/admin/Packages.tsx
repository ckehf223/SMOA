import { useState, type FormEvent } from 'react';
import { useDiscardGuard } from '../../hooks/useWorkspace';
import { classDistrictChoices } from '@legacy/package-scope.js';
import { api, errorMessage } from '../../api/client';
import { ActionButton } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { column } from '../../components/report/Report';
import { Badge, Button, Field, Notice } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { districtKey } from '../../lib/districts';
import type { DataScope, Permission } from '../../types/auth';
import type { District, Row } from '../../types/common';
import { AdminStatus, normalize } from './shared';

const base = '/api/admin/packages', url = (pkg: Row) => base + '/' + encodeURIComponent(pkg.packageId), none: Permission = { access: false, read: false, write: false, export: false };
type Permissions = Record<string, Permission>;
const scopeLabel = (scope: DataScope) => scope.type === 'ALL' ? '전체' : `지정 구역 ${scope.districts.length}개`;
const sameScope = (a: DataScope, b: DataScope) => a.type === b.type && JSON.stringify(a.districts.map(districtKey).sort()) === JSON.stringify(b.districts.map(districtKey).sort());
const samePermissions = (a: Permissions, b: Permissions) => { const ids = Object.keys(a); return ids.length === Object.keys(b).length && ids.every(id => id in b && (Object.keys(none) as (keyof Permission)[]).every(key => !!a[id][key] === !!b[id][key])); };

export default function Packages() {
  const packages = useReport<Row[]>(base), programs = useReport<Row[]>('/api/admin/programs'), reference = useReport<Row>('/api/admin/reference');
  return <Page bodyClass="identity-admin"><AdminStatus queries={[packages, programs, reference]}>{packages.data && programs.data && reference.data && <Editor packages={packages.data} programs={programs.data} reference={reference.data} reload={packages.reload} />}</AdminStatus></Page>;
}
function Editor({ packages, programs, reference, reload }: { packages: Row[]; programs: Row[]; reference: Row; reload: () => void }) {
  const fallback = (packages.find(item => !item.superAdmin) ?? packages[0])?.packageId as string | undefined;
  const [chosen, setChosen] = useState<string | null | undefined>(fallback), [search, setSearch] = useState(''), [dirty, setDirty] = useState(false), [round, setRound] = useState(0);
  const selected = chosen === null ? null : packages.find(item => item.packageId === chosen) ?? packages.find(item => item.packageId === fallback) ?? null, creating = chosen === null || !selected;
  const found = packages.filter(item => [item.packageId, item.name, scopeLabel(item.dataScope)].some(value => normalize(value).includes(normalize(search))));
  useDiscardGuard(dirty, '저장하지 않은 패키지 변경을 버리고 이동할까요?');
  const pick = (id: string | null) => { if ((id === null ? creating : selected?.packageId === id && !creating) || (dirty && !window.confirm('저장하지 않은 변경을 취소할까요?'))) return; setDirty(false); setChosen(id); };
  const removeButton = (item: Row, look: string, label: string) => <ActionButton look={look} aria-label={`${item.name} 패키지 삭제`} disabled={item.superAdmin || item.accountCount > 0} title={item.superAdmin ? '총관리자 시스템 패키지는 보호됩니다.' : item.accountCount > 0 ? '연결된 계정의 패키지를 먼저 변경해 주세요.' : '권한 패키지 삭제'}
    confirm={`'${item.name}' 패키지를 삭제할까요?`} success="패키지를 삭제했습니다." onDone={() => { if (chosen === item.packageId) { setDirty(false); setChosen(fallback); } reload(); }} run={() => api.write('DELETE', url(item))}>{label}</ActionButton>;
  return <div className="package-layout"><aside className="panel package-list" aria-labelledby="package-list-title"><div className="package-section-header"><h3 id="package-list-title">패키지 목록</h3><Button look="primary small" icon="plus" onClick={() => pick(null)}>패키지 추가</Button></div>
    <Field label="패키지 검색"><input type="search" placeholder="패키지 이름 또는 ID" value={search} onChange={event => setSearch(event.target.value)} /></Field>
    <p className="muted identity-search-count" role="status">{found.length.toLocaleString('ko-KR')}개 / 전체 {packages.length.toLocaleString('ko-KR')}개{selected && !found.includes(selected) && ` · 편집 중 ${selected.name}`}</p>
    <DataTable<Row> id="permissions.packages" label="권한 패키지 관리" rows={found} rowKey={item => item.packageId} empty={packages.length ? '검색 조건에 해당하는 패키지가 없습니다.' : '등록된 패키지가 없습니다.'} columns={[column('name', '패키지', item => <button type="button" className="package-select" aria-pressed={!creating && item === selected} aria-label={item.name + ' 선택'} onClick={() => pick(item.packageId)}><strong>{item.name}</strong><small>{scopeLabel(item.dataScope)}</small>
      {item.superAdmin ? <Badge kind="warn">시스템 보호</Badge> : !item.active && <Badge kind="error">비활성</Badge>}</button>, { value: item => item.name }), column('accountCount', '계정'), column('actions', '관리', item => removeButton(item, 'small danger', '삭제'), { sort: false })]} /></aside>
    <section className="panel package-editor" aria-labelledby="package-editor-title">{selected?.superAdmin && !creating ? <><h3 id="package-editor-title">{selected.name}</h3><div className="package-system-summary"><Badge kind="warn">시스템 보호</Badge><p>프로그램 권한 전체 · 데이터 범위 전체</p><p className="muted">연결된 계정 {selected.accountCount}개</p></div></>
      : <PackageForm key={(creating ? 'new' : selected!.packageId) + round} pkg={creating ? null : selected} {...{ programs, reference }} onDirty={setDirty} onSaved={saved => { setDirty(false); setChosen(saved.packageId); reload(); }} onCancel={() => { setDirty(false); if (creating) setChosen(fallback); else setRound(round + 1); }} remove={item => removeButton(item, 'danger', '패키지 삭제')} />}</section></div>;
}

function PackageForm({ pkg, programs, reference, onDirty, onSaved, onCancel, remove }: { pkg: Row | null; programs: Row[]; reference: Row; onDirty: (dirty: boolean) => void; onSaved: (saved: Row) => void; onCancel: () => void; remove: (pkg: Row) => React.ReactNode }) {
  const [original, setOriginal] = useState({ name: (pkg?.name ?? '') as string, active: (pkg?.active ?? true) as boolean, permissions: (pkg?.permissions ?? {}) as Permissions, dataScope: (pkg?.dataScope ?? { type: 'ORG', districts: [] }) as DataScope });
  const [value, setValue] = useState(original), [busy, setBusy] = useState(false), [error, setError] = useState(''), granted = (permissions: Permissions) => Object.fromEntries(Object.entries(permissions).filter(([, item]) => item.access));
  function changes(next = value) {
    const patch: Row = {};
    if (next.name.trim() !== original.name) patch.name = next.name.trim();
    if (next.active !== original.active) patch.active = next.active;
    if (!samePermissions(granted(next.permissions), original.permissions)) patch.permissions = granted(next.permissions);
    if (!sameScope(next.dataScope, original.dataScope)) patch.dataScope = next.dataScope;
    return patch;
  }
  const set = (patch: Partial<typeof value>) => { const next = { ...value, ...patch }; setValue(next); onDirty(Object.keys(changes(next)).length > 0); };
  async function submit(event: FormEvent) {
    event.preventDefault();
    const patch = changes();
    if (busy || (pkg && !Object.keys(patch).length)) return;
    setBusy(true); setError('');
    try { const saved = pkg ? await api.write<Row>('PATCH', url(pkg), patch) : await api.write<Row>('POST', base, { name: value.name.trim(), active: value.active, permissions: granted(value.permissions), dataScope: value.dataScope });
      toast('패키지를 저장했습니다.', 'ok'); const next = { name: saved.name, active: saved.active, permissions: saved.permissions, dataScope: saved.dataScope }; setOriginal(next); setValue(next); onSaved(saved); } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false);
  }
  return <><h3 id="package-editor-title">{pkg ? `${pkg.name} 편집` : '새 패키지'}</h3><form onSubmit={submit}><fieldset className="package-fields" disabled={busy}><div className="package-editor-basics"><Field label="패키지 이름"><input required maxLength={50} value={value.name} onChange={event => set({ name: event.target.value })} /></Field>
    <label className="package-status"><input type="checkbox" checked={value.active} onChange={event => set({ active: event.target.checked })} /> 사용</label></div><Programs programs={programs} value={value.permissions} onChange={permissions => set({ permissions })} /><ScopePicker reference={reference} value={value.dataScope} onChange={dataScope => set({ dataScope })} />
    <div className="row package-editor-actions"><Button look="primary" type="submit">패키지 저장</Button><Button onClick={onCancel}>취소</Button>{pkg && remove(pkg)}</div>{pkg?.accountCount > 0 && <p className="muted">계정 {pkg!.accountCount}개가 연결되어 있습니다. 계정의 패키지를 바꾼 뒤 삭제할 수 있습니다.</p>}{error && <Notice kind="error">{error}</Notice>}</fieldset></form></>;
}

const columns = [['access', '접근'], ['write', '저장'], ['export', '내보내기']] as const;
function Programs({ programs, value, onChange }: { programs: Row[]; value: Permissions; onChange: (value: Permissions) => void }) {
  const [picking, setPicking] = useState(false), byId = new Map(programs.map(item => [item.programId as string, item])), shown = Object.entries(value).flatMap(([id, permission]) => { const program = byId.get(id); return program?.active && !program.superAdminOnly ? [{ id, permission, program }] : []; });
  function toggle(id: string, program: Row, key: 'access' | 'write' | 'export', checked: boolean) {
    const next = key === 'access' ? checked ? { ...value[id], access: true, read: program.actions.includes('read') } : none : { ...value[id], [key]: checked, ...(checked ? { read: true } : {}) };
    onChange({ ...value, [id]: next });
  }
  return <section className="package-editor-section"><div className="package-section-header"><h4>프로그램별 권한</h4><Button look="small" onClick={() => setPicking(true)}>프로그램 추가</Button></div><p className="muted package-hint">접근을 켜면 메뉴와 조회 권한이 함께 열립니다.</p>
    <div className="table-wrap"><table className="data perm-grid"><thead><tr><th scope="col">프로그램</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}<th scope="col" aria-label="제거" /></tr></thead><tbody>{shown.map(({ id, permission, program }) => { const supports = (action: string) => program.actions.includes(action); return <tr key={id}><td className="package-program-name"><span>{program.name}</span><small className="muted">{program.group}</small>{permission.access && !permission.read && supports('read') && <small className="muted">메뉴만</small>}</td>
      {columns.map(([key, label]) => <td key={key}><input type="checkbox" aria-label={`${program.name} ${label}`} checked={!!permission[key]} disabled={key !== 'access' && (!permission.access || !supports('read') || !supports(key))} onChange={event => toggle(id, program, key, event.target.checked)} /></td>)}
      <td><Button look="small" aria-label={`${program.name} 제거`} onClick={() => { const next = { ...value }; delete next[id]; onChange(next); }}>제거</Button></td></tr>; })}{!shown.length && <tr><td colSpan={5} className="muted">프로그램을 추가해 주세요.</td></tr>}</tbody></table></div>
    {picking && <ProgramPicker programs={programs.filter(item => item.active && !item.superAdminOnly && !(item.programId in value))} onClose={() => setPicking(false)} onPick={items => { onChange({ ...value, ...Object.fromEntries(items.map(item => [item.programId, { ...none, access: true, read: item.actions.includes('read') }])) }); setPicking(false); }} />}</section>;
}
function ProgramPicker({ programs, onPick, onClose }: { programs: Row[]; onPick: (items: Row[]) => void; onClose: () => void }) {
  const [text, setText] = useState(''), [selected, setSelected] = useState<string[]>([]), shown = programs.filter(item => normalize(`${item.name} ${item.group ?? ''} ${item.programId}`).includes(normalize(text)));
  return <Dialog className="package-program-picker" labelledBy="program-picker-title" onClose={onClose}><form onSubmit={event => { event.preventDefault(); event.stopPropagation(); if (selected.length) onPick(programs.filter(item => selected.includes(item.programId))); }}><h3 id="program-picker-title">프로그램 선택</h3><p className="muted package-hint">추가할 때 접근 권한이 기본으로 선택됩니다.</p>
    <Field label="프로그램 검색"><input type="search" placeholder="이름, 그룹, ID" autoFocus value={text} onChange={event => setText(event.target.value)} /></Field><div className="package-program-choices">{shown.map(item => <label key={item.programId} className="package-program-choice"><input type="checkbox" checked={selected.includes(item.programId)} onChange={event => setSelected(event.target.checked ? [...selected, item.programId] : selected.filter(id => id !== item.programId))} />
      <span><strong>{item.name}</strong><small className="muted">{[item.group, item.programId].filter(Boolean).join(' · ')}</small></span></label>)}{!shown.length && <p className="muted">{programs.length ? '검색에 맞는 프로그램이 없습니다.' : '추가할 수 있는 프로그램이 없습니다.'}</p>}</div>
    <div className="package-picker-actions"><span className="muted" role="status">{selected.length}개 선택</span><Button onClick={onClose}>취소</Button><Button look="primary" type="submit" disabled={!selected.length}>선택한 프로그램 추가</Button></div></form></Dialog>;
}

interface ClassGroup { regionCode: string; regionName: string; classCode: string; name: string; districts: Row[] }
function ScopePicker({ reference, value, onChange }: { reference: Row; value: DataScope; onChange: (scope: DataScope) => void }) {
  const [initial] = useState(value.districts), regions = new Map<string, Row>(reference.regions.map((row: Row) => [row.regionCode, row])), isActive = (row: Row) => !!row.active && !!regions.get(row.regionCode)?.active, keys = new Set(value.districts.map(districtKey));
  const listed = (reference.districts as Row[]).filter(row => isActive(row) || initial.some(item => districtKey(item) === districtKey(row))), missing = initial.filter(item => !reference.districts.some((row: District) => districtKey(row) === districtKey(item)));
  const entries: { row: Row; note: string }[] = [...listed.map(row => ({ row, note: isActive(row) ? '' : ' (비활성)' })), ...missing.map(row => ({ row: row as Row, note: ' (등록되지 않음)' }))];
  const [removed, setRemoved] = useState<string[]>([]), all = value.type === 'ALL', regionName = (code: string) => regions.get(code)?.name ?? code;
  const apply = (rows: Row[], checked: boolean) => { const changed = new Set(rows.map(districtKey)); const kept = value.districts.filter(item => !changed.has(districtKey(item))); if (!checked) setRemoved([...removed, ...entries.filter(entry => entry.note && changed.has(districtKey(entry.row))).map(entry => districtKey(entry.row))]);
    onChange({ type: 'ORG', districts: checked ? [...kept, ...rows.map(row => ({ regionCode: row.regionCode as string, districtCode: row.districtCode as string }))] : kept }); };
  const classes = Map.groupBy((classDistrictChoices as unknown as (reference: Row) => ClassGroup[])(reference), group => group.regionCode), active = entries.filter(entry => !entry.note).map(entry => entry.row);
  return <fieldset className="package-editor-section package-scope"><legend>데이터 범위</legend><div className="check-list"><label><input type="radio" name="package-scope" checked={all} onChange={() => onChange({ type: 'ALL', districts: [] })} /> 전체</label><label><input type="radio" name="package-scope" checked={!all} onChange={() => onChange({ type: 'ORG', districts: initial.filter(item => !removed.includes(districtKey(item))) })} /> 반·구역 지정 (복수 선택)</label></div>
    {!all && <div className="package-districts"><p className="muted package-hint">반을 선택하면 현재 명부의 소속 구역들이 함께 선택됩니다. 저장한 구역 목록을 기준으로 각 구역의 전체 자료에 권한이 적용됩니다.</p>
      <section className="package-class-presets"><h4>반으로 구역 선택</h4>{classes.size ? [...classes].map(([code, groups]) => <fieldset key={code} className="package-district-region"><legend>{regionName(code)}</legend><div className="package-class-choices">{groups.map(group => { const count = group.districts.filter(row => keys.has(districtKey(row))).length; return <label key={group.classCode} className="package-class-choice">
        <input type="checkbox" aria-label={`${group.regionName} ${group.name} 소속 구역 선택`} checked={count === group.districts.length} ref={node => { if (node) node.indeterminate = count > 0 && count < group.districts.length; }} onChange={event => apply(group.districts, event.target.checked)} /><span><strong>{group.name}</strong><small>{group.districts.map(row => row.name).join(' · ')}</small></span></label>; })}</div></fieldset>)
        : <p className="muted package-hint">현재 명부에 반·구역 연결이 없습니다. 아래에서 구역을 여러 개 선택할 수 있습니다.</p>}</section>
      <div className="package-section-header"><h4>구역 직접 선택 (복수 선택)</h4><div className="actions"><Button look="small" onClick={() => onChange({ type: 'ORG', districts: active.map(row => ({ regionCode: row.regionCode, districtCode: row.districtCode })) })}>활성 구역 모두 선택</Button><Button look="small" onClick={() => onChange({ type: 'ORG', districts: [] })}>모두 해제</Button></div></div>
      {[...Map.groupBy(entries, entry => entry.row.regionCode as string)].map(([code, rows]) => <fieldset key={code} className="package-district-region"><legend>{regionName(code)}</legend><div className="package-district-choices">{rows.map(({ row, note }) => { const key = districtKey(row); return <label key={key} className="package-district-choice"><input type="checkbox" aria-label={`${regionName(code)} ${row.name ?? row.districtCode}`} checked={keys.has(key)} disabled={!!note && !keys.has(key)} onChange={event => apply([row], event.target.checked)} /><span>{row.name ?? row.districtCode}{note}</span></label>; })}</div></fieldset>)}
      <p className="package-scope-summary" role="status">{keys.size ? `선택한 구역 ${keys.size}개 · ` + entries.filter(entry => keys.has(districtKey(entry.row))).map(({ row }) => `${regionName(row.regionCode)} / ${row.name ?? row.districtCode}`).join(', ') : '선택한 구역 0개 · 데이터에 접근할 수 없습니다.'}</p></div>}</fieldset>;
}
