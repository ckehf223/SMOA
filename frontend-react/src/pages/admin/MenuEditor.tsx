import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client';
import { Badge, Button, Field, Select } from '../../components/ui/basic';
import { Icon, ProgramIcon } from '../../components/ui/Icon';
import { toast } from '../../components/ui/toast';
import { menuPath, menuTree } from '../../lib/menu';
import type { MenuItem } from '../../types/auth';
import type { Row } from '../../types/common';

interface Node extends Partial<Omit<Row, 'children'>> { name: string; path?: string; programId?: string; group?: string; children?: Node[]; editedName?: string }
const join = (path: string, name: string) => path ? path + ' / ' + name : name, keyOf = (node: Node) => node.programId ? 'program:' + node.programId : 'group:' + node.path;
function find(nodes: Node[], key: string): { node: Node; index: number; siblings: Node[] } | null {
  for (const [index, node] of nodes.entries()) { if (keyOf(node) === key) return { node, index, siblings: nodes }; const found = node.children && find(node.children, key); if (found) return found; }
  return null;
}
const branches = (group = '') => { let path = ''; return menuPath(group).map(name => (path = join(path, name))); };
const groupPaths = (nodes: Node[]): string[] => nodes.flatMap(node => node.children ? [node.path!, ...groupPaths(node.children)] : []);
const childrenOf = (nodes: Node[], path: string) => path ? find(nodes, 'group:' + path)!.node.children! : nodes;

/** 화면 순서대로 번호를 다시 매겨 서버가 받는 배치 형식으로 바꾼다. */
function payload(tree: Node[]) {
  const groups: Row[] = [], placements: Row[] = [];
  let sortOrder = 0;
  const visit = (nodes: Node[], parent: string) => {
    const names = new Set<string>();
    for (const node of nodes) {
      sortOrder += 10;
      if (node.programId) { placements.push({ programId: node.programId, group: parent, sortOrder, name: node.editedName }); continue; }
      const path = join(parent, node.name);
      if (!node.name || node.name.includes('/') || path.length > 30) throw new Error('그룹 이름에 / 문자를 사용할 수 없으며, 전체 경로는 30자 이하여야 합니다.');
      if (names.has(node.name)) throw new Error('같은 위치에 동일한 그룹 이름이 있습니다.');
      names.add(node.name);
      groups.push({ path, sortOrder });
      visit(node.children!, path);
    }
  };
  visit(tree, '');
  return { groups, placements };
}

export function MenuEditor({ programs, layout, reload, addProgram, editProgram }: { programs: Row[]; layout: Row; reload: () => void; addProgram: (group: string) => void; editProgram: (id: string) => void }) {
  const client = useQueryClient(), places = new Map<string, Row>(layout.placements.map((item: Row) => [item.programId, item]));
  const tree = menuTree(programs.map(item => ({ ...item, ...places.get(item.programId) })) as unknown as MenuItem[], layout.groups) as unknown as Node[];
  const [chosen, setChosen] = useState<string | null | undefined>(undefined), current = chosen === null ? null : (chosen ? find(tree, chosen)?.node : null) ?? tree[0] ?? null;
  const [open, setOpen] = useState(() => new Set(branches(current?.path || current?.group))), [busy, setBusy] = useState(false), [error, setError] = useState(''), heading = useRef<HTMLHeadingElement>(null), focus = useRef(false);
  useEffect(() => { if (focus.current) { focus.current = false; heading.current?.focus(); } });
  const toggle = (path: string, expanded = !open.has(path)) => setOpen(previous => { const next = new Set(previous); if (expanded) next.add(path); else next.delete(path); return next; });
  const choose = (key: string | null) => { focus.current = true; setError(''); setChosen(key); };
  async function submit(change: (draft: Node[]) => string | null) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const draft = structuredClone(tree), selection = change(draft);
      await api.write('PATCH', '/api/admin/menu-layout', payload(draft));
      toast('메뉴 배치를 저장했습니다.', 'ok');
      setChosen(selection ?? undefined);
      void client.invalidateQueries({ queryKey: ['me'] });
      reload();
    } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false);
  }
  const rows = (nodes: Node[]) => nodes.map(node => { const key = keyOf(node), expanded = !!node.path && open.has(node.path), branch = !!node.children?.length; return <li key={key}><div className="menu-edit-row">{branch ? <button type="button" className="menu-edit-toggle" aria-expanded={expanded} aria-label={node.path + (expanded ? ' 접기' : ' 펼치기')} onClick={() => toggle(node.path!)}><Icon name="chevron" /></button> : <span aria-hidden="true" />}
    <button type="button" className={`menu-edit-node${node.children ? ' menu-edit-group' : ''}`} aria-pressed={current !== null && key === keyOf(current)} onClick={() => { if (branch) toggle(node.path!, true); choose(key); }}>{node.children ? <Icon name="flow" /> : <ProgramIcon id={node.programId!} />}<span className="menu-edit-name">{node.name}</span>{!node.children && !node.active && <Badge kind="warn">비활성</Badge>}</button></div>
    {branch && expanded && <ul className="menu-edit-children" role="list">{rows(node.children!)}</ul>}</li>; });
  return <div className="menu-edit-layout" inert={busy}><section className="panel menu-edit-navigation" aria-labelledby="menu-edit-tree-title"><h3 id="menu-edit-tree-title">메뉴 구조</h3><div className="actions menu-edit-tools"><Button look="small" icon="plus" onClick={() => choose(null)}>메뉴 그룹 추가</Button><Button look="small" icon="plus" onClick={() => addProgram('')}>최상위 프로그램 추가</Button></div>
    <div className="menu-edit-viewport"><ul className="menu-edit-tree" role="list">{tree.length ? rows(tree) : <li className="muted menu-edit-empty">등록된 메뉴가 없습니다.</li>}</ul></div></section>
    <NodeForm key={current ? keyOf(current) : 'new'} {...{ node: current, tree, error, heading, submit, addProgram, editProgram }} back={() => { for (const path of branches(current?.path || current?.group)) toggle(path, true); requestAnimationFrame(() => document.querySelector<HTMLElement>('.menu-edit-node[aria-pressed="true"]')?.focus()); }} /></div>;
}

function NodeForm({ node, tree, error, heading, submit, addProgram, editProgram, back }: { node: Node | null; tree: Node[]; error: string; heading: React.RefObject<HTMLHeadingElement | null>; submit: (change: (draft: Node[]) => string | null) => Promise<void>; addProgram: (group: string) => void; editProgram: (id: string) => void; back: () => void }) {
  const program = !!node?.programId, key = node ? keyOf(node) : '', oldParent = program ? node!.group || '' : node ? menuPath(node.path!).slice(0, -1).join(' / ') : '';
  const [name, setName] = useState(node?.name ?? ''), [parent, setParent] = useState(oldParent), place = node && find(tree, key);
  const parents = groupPaths(tree).filter(path => program || (!path.includes('/') && path !== node?.path && !node?.children?.some(child => child.children)));
  const move = (delta: number) => submit(draft => { const { siblings, index } = find(draft, key)!; [siblings[index], siblings[index + delta]] = [siblings[index + delta], siblings[index]]; return key; });
  const save = (event: FormEvent) => { event.preventDefault(); void submit(draft => { const label = name.trim();
    if (!node) { childrenOf(draft, parent).push({ name: label, children: [] }); return 'group:' + join(parent, label); }
    const target = find(draft, key)!;
    if (program) { if (!label) throw new Error('메뉴 이름을 입력해 주세요.'); if (label !== node.name) target.node.editedName = label; } else target.node.name = label;
    if (oldParent !== parent) { const destination = childrenOf(draft, parent); target.siblings.splice(target.index, 1); destination.push(target.node); }
    return program ? key : 'group:' + join(parent, label); }); };
  return <section className="panel menu-edit-fields" aria-labelledby="menu-edit-title"><Button look="small" className="menu-edit-back" icon="back" onClick={back}>메뉴 구조로</Button><header className="menu-edit-header"><span className="menu-edit-symbol">{program ? <ProgramIcon id={node!.programId!} /> : <Icon name="flow" />}</span><div className="menu-edit-title-block"><h3 id="menu-edit-title" tabIndex={-1} ref={heading}>{node?.name || '메뉴 그룹 추가'}</h3><p className="muted">{oldParent || '최상위'}</p></div>
    {program ? <Badge kind={node!.active ? 'ok' : 'warn'}>{node!.active ? '사용' : '비활성'}</Badge> : node && <span className="muted menu-edit-child-count">하위 메뉴 {node.children!.length}개</span>}</header>{error && <p className="error" role="alert">{error}</p>}
    <form className="menu-edit-form" onSubmit={save}><div className="menu-edit-form-fields"><Field label={program ? '메뉴 이름' : '그룹 이름'}><input required maxLength={program ? 50 : 30} value={name} onChange={event => setName(event.target.value)} /></Field><Field label="상위 그룹"><Select value={parent} options={[['', program ? '최상위 독립 메뉴' : '최상위'], ...parents.map(path => [path, path] as const)]} onValue={setParent} /></Field></div>
      <div className="actions"><Button look="primary small" type="submit">저장</Button>{program ? <Button look="small" icon="edit" onClick={() => editProgram(node!.programId!)}>프로그램 정보 수정</Button> : node && <Button look="small" icon="plus" onClick={() => addProgram(node.path!)}>이 그룹에 프로그램 추가</Button>}
        {node && !program && !node.children!.length && <Button look="small" onClick={() => void submit(draft => { const { siblings, index } = find(draft, key)!; siblings.splice(index, 1); return oldParent ? 'group:' + oldParent : null; })}>빈 그룹 삭제</Button>}</div></form>
    {place && <div className="menu-edit-order"><p><strong>표시 순서</strong><span className="muted">{place.index + 1} / {place.siblings.length}</span></p><div className="actions"><Button look="small" icon="up" disabled={!place.index} onClick={() => void move(-1)}>위로 이동</Button><Button look="small" icon="down" disabled={place.index + 1 >= place.siblings.length} onClick={() => void move(1)}>아래로 이동</Button></div></div>}
    {program && <dl className="menu-edit-program-info">{[['프로그램 ID', node!.programId], ['모듈', node!.moduleId], ['페이지 경로', node!.pagePath]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>}</section>;
}
