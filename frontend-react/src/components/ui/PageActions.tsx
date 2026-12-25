import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** 하위 탭에서 제목 옆 동작 자리에 버튼을 넣는다. */
export function PageActions({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector('.program-page [data-page-actions]')), []);
  return host ? createPortal(children, host) : null;
}
