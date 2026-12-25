import { useEffect, useState } from 'react';
import { readViewState, writeViewState } from '../lib/viewState';
import { useProgram } from './useSession';

// URL에는 검색어나 이름이 포함될 수 있다. 비교는 메모리에서만 하고 페이지 번호만 기억한다.
export function useListPage(list: string, condition: string) {
  const { programId } = useProgram(), key = 'page.' + list;
  const [place, setPlace] = useState(() => {
    const saved = readViewState<number>(programId, key, 1);
    return { condition, page: Number.isSafeInteger(saved) && saved > 0 ? saved : 1 };
  });
  const page = place.condition === condition ? place.page : 1;
  useEffect(() => {
    if (place.condition !== condition) setPlace({ condition, page: 1 });
    writeViewState(programId, key, page);
  }, [condition, place.condition, programId, key, page]);
  return [page, (next: number) => setPlace({ condition, page: next })] as const;
}
