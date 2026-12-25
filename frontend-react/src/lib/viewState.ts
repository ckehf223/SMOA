import { useCallback, useRef, useState } from 'react';

/** 계정·메뉴별 조회 조건과 탭 선택. 이름·연락처 같은 조회 결과는 저장하지 않는다. */
const PREFIX = 'smoa.react.view.v1:';
let account = '';
export const setViewStateAccount = (accountId: string) => { account = accountId; };

const storageKey = (program: string, key: string) => `${PREFIX}${account}:${program}:${key}`;

export function readViewState<T>(program: string, key: string, fallback: T): T {
  try {
    const saved = sessionStorage.getItem(storageKey(program, key));
    return saved === null ? fallback : JSON.parse(saved) as T;
  } catch { return fallback; }
}
export function writeViewState(program: string, key: string, value: unknown) {
  try { sessionStorage.setItem(storageKey(program, key), JSON.stringify(value)); } catch { /* 저장소를 쓸 수 없음 */ }
}
export function clearViewState(program?: string) {
  const prefix = program ? storageKey(program, '') : PREFIX;
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
  } catch { /* 저장소를 쓸 수 없음 */ }
}

export function useViewState<T>(program: string, key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readViewState(program, key, fallback));
  const latest = useRef(value);
  latest.current = value;
  const update = useCallback((next: T | ((previous: T) => T)) => {
    const resolved = typeof next === 'function' ? (next as (previous: T) => T)(latest.current) : next;
    latest.current = resolved;
    writeViewState(program, key, resolved);
    setValue(resolved);
  }, [program, key]);
  return [value, update] as const;
}
