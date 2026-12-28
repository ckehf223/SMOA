import type { SheetView } from './query';

/** 순서는 키만 참조한다. 삭제되거나 권한 밖인 보기는 건너뛰고 새 보기는 끝에 둔다. */
export function orderedViews(views: SheetView[], order: string[]): SheetView[] {
  const available = new Map(views.map(view => [view.key, view]));
  const sorted: SheetView[] = [];
  for (const key of order) {
    const item = available.get(key);
    if (item) { sorted.push(item); available.delete(key); }
  }
  return sorted.concat([...available.values()]);
}

export function moveView(keys: string[], key: string, to: number): string[] {
  const from = keys.indexOf(key);
  if (from < 0 || from === to || to < 0 || to >= keys.length) return keys;
  const next = keys.slice();
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}
