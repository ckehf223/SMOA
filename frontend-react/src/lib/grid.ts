import { Children, isValidElement, type ReactNode } from 'react';

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
const numeric = /^([+-]?[\d,]+(?:\.\d+)?)(?:\s*(?:건|명|회|개|%p?|점|분|인시간))?(?=$|\s*[·/])/;
const totalLabel = /^(합계|총계|전체 합계|조회 합계|조회 범위 합계|구역 소계|소계)$/;
export type GridValue = string | number | null;

/** 화면에 보이는 문자열을 기존 표와 같은 규칙으로 정렬 값으로 바꾼다. */
export function gridValue(raw: string): GridValue {
  const text = raw.trim();
  if (!text || ['—', '미입력', '미설정', '산출 불가', '미기록'].includes(text)) return null;
  const duration = text.match(/^(?:(\d[\d,]*)시간)\s*(?:(\d[\d,]*)분)?$/);
  if (duration) return Number(duration[1].replaceAll(',', '')) * 60 + Number((duration[2] || '0').replaceAll(',', ''));
  const amount = text.match(numeric);
  return amount ? Number(amount[1].replaceAll(',', '')) : text;
}

export function compareGridValues(x: GridValue, y: GridValue, direction: number): number {
  if (x == null || y == null) return x == null ? y == null ? 0 : 1 : -1;
  return direction * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)));
}

export const isTotalLabel = (text: string) => totalLabel.test(text.trim());

export function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') return String(node);
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return Children.toArray(node).map(nodeText).join('');
}
