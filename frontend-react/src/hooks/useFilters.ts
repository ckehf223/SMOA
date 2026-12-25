import { useCallback, useRef, useState } from 'react';
import { readViewState, writeViewState } from '../lib/viewState';
import type { Values } from '../lib/query';

/**
 * 조회 조건의 입력값(draft)과 마지막으로 조회한 값(applied)을 나눈다.
 * 조건은 계정·메뉴별로 기억하고, 주소로 받은 조건이 있으면 그 값을 우선한다.
 */
export function useFilters<T extends Values>(program: string, key: string, defaults: T, routed?: Partial<T> | null, resetTo: T = defaults) {
  const [initial] = useState<T>(() => {
    const hasRoute = routed && Object.keys(routed).length > 0;
    const saved = hasRoute ? routed : readViewState<Partial<T>>(program, key, {});
    const value = { ...defaults } as Values;
    for (const [name, item] of Object.entries(saved)) if (name in defaults && typeof item === 'string') value[name] = item;
    if (hasRoute) writeViewState(program, key, value);
    return value as T;
  });
  const [draft, setDraft] = useState(initial);
  const [applied, setApplied] = useState(initial);
  const latest = useRef(draft);
  const set = useCallback((patch: Partial<T>) => {
    latest.current = { ...latest.current, ...patch };
    writeViewState(program, key, latest.current);
    setDraft(latest.current);
  }, [program, key]);
  /** 조건이 바뀌었으면 true. 같으면 false 이므로 화면이 새로고침을 선택한다. */
  const submit = useCallback((patch?: Partial<T>) => {
    if (patch) set(patch);
    const changed = JSON.stringify(latest.current) !== JSON.stringify(applied);
    if (changed) setApplied(latest.current);
    return changed;
  }, [set, applied]);
  const reset = () => submit(resetTo);
  return { draft, applied, set, submit, reset };
}
export type Filters<T extends Values> = ReturnType<typeof useFilters<T>>;
