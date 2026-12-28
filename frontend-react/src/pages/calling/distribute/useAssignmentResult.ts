import { useEffect, useRef } from 'react';
import type { Row } from '../../../types/common';
import type { SheetHandle } from '../sheet/Sheet';

interface Options {
  openResult: SheetHandle['openResult'];
  refresh: () => void;
  pending: { row: Row; round: Row }[];
  total: number;
  version: unknown;
  busy: boolean;
  disabled: boolean;
}

/** 저장 후 다음은 현재 필터의 목록이 갱신된 뒤 남은 첫 건을 열고, 단건 버전 검사를 다시 거친다. */
export function useAssignmentResult({ openResult, refresh, pending, total, version, busy, disabled }: Options) {
  const root = useRef<HTMLDivElement>(null);
  const follow = useRef<{ version: unknown; id: string; code: string } | null>(null);
  function open(row: Row, code: string, anchor: HTMLElement) {
    return openResult(row, code, anchor, {
      more: total > 1,
      refresh: next => {
        follow.current = next ? { version, id: row.id, code } : null;
        refresh();
      },
    });
  }
  useEffect(() => {
    const previous = follow.current;
    if (!previous || busy) return;
    if (disabled) { follow.current = null; return; }
    if (previous.version === version) return;
    follow.current = null;
    const next = pending.find(({ row, round }) => round.callerName && (row.id !== previous.id || String(round.code) !== previous.code));
    if (next && root.current) void open(next.row, String(next.round.code), root.current);
  });
  return { root, open };
}
