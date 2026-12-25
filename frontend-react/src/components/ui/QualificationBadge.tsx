import '@legacy-css/qualification-badges.css';
import type { ButtonHTMLAttributes } from 'react';

type Labels = Record<string, [string, string, string]>;
const decisions: Labels = { O: ['합자 O', 'pass', '✓'], X: ['비합 X', 'fail', '×'], REVIEW: ['검토 필요', 'review', '?'] };
const checks: Labels = { PASS: ['충족', 'pass', '✓'], FAIL: ['미충족', 'fail', '×'], UNKNOWN: ['확인 필요', 'review', '?'] };
const advice: Labels = { PASS: ['참고 · 확보 가능성', 'neutral', 'i'], FAIL: ['참고 · 확보 어려움', 'neutral', 'i'], UNKNOWN: ['참고 · 판단 유보', 'neutral', 'i'] };
const kinds = { decision: [decisions, '합자 참고 판별'], check: [checks, '항목 판정'], advice: [advice, '분야 참고 의견 · 최종 판정 미반영'] } as const;

export function QualificationBadge({ value, kind = 'decision', onClick, ...rest }: { value?: string | null; kind?: keyof typeof kinds } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const [labels, title] = kinds[kind], [text, tone, symbol] = labels[value ?? ''] ?? ['미판별', 'neutral', '–'], className = 'qualification-tag qualification-tag--' + tone;
  const body = <><span className="qualification-tag__symbol" aria-hidden="true">{symbol}</span><span>{text}</span></>;
  return onClick ? <button type="button" className={className} aria-label={`${title}: ${text}`} onClick={onClick} {...rest}>{body}</button> : <span className={className} aria-label={`${title}: ${text}`}>{body}</span>;
}
