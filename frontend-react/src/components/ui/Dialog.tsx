import { showCallingPopover } from '@legacy/calling-popover.js';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** 화면 일부에만 걸리는 스타일을 받도록 팝업을 붙일 자리. 없으면 본문에 붙인다. */
export const DialogHost = createContext<HTMLElement | null>(null);
interface Props {
  onClose: () => void; className?: string; label?: string; labelledBy?: string; locked?: boolean; children: ReactNode;
  /** 누른 버튼 옆에 띄운다. 없으면 화면 가운데에 띄운다. */
  anchor?: Element | null; preferSide?: boolean; backdropClose?: boolean; repositionOnResize?: boolean;
}

/** 열려 있는 동안만 렌더링한다. 닫아도 부모 화면의 조회 결과·입력은 그대로 남는다. */
export function Dialog({ onClose, className = 'panel', label, labelledBy, locked = false, anchor, preferSide = false, backdropClose, repositionOnResize, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null), scoped = useContext(DialogHost), latest = useRef(onClose), place = useRef({ anchor, preferSide, repositionOnResize });
  latest.current = onClose;
  // 화면별 스타일 범위를 그대로 받도록 본문 안에 붙인다. 모달은 최상위 레이어에 그려진다.
  const [host] = useState(() => scoped ?? document.querySelector('.program-body') ?? document.querySelector('.workarea') ?? document.body);
  useEffect(() => {
    const dialog = ref.current!, returnTo = document.activeElement, closed = () => { if (!dialog.open) latest.current(); }, { anchor, ...options } = place.current;
    const release = anchor ? showCallingPopover(dialog, anchor, options) as () => void : undefined;
    if (!dialog.open) dialog.showModal();
    // autoFocus는 창이 열리기 전에 실행되므로 표시해 둔 입력에 다시 맞춘다.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    // 이동하거나 누른 버튼이 사라지면 위치 계산 쪽에서 닫는다.
    dialog.addEventListener('close', closed);
    return () => {
      dialog.removeEventListener('close', closed);
      release?.();
      dialog.close();
      if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={ref} className={className} aria-label={label} aria-labelledby={labelledBy}
    onClick={event => {
      if (!backdropClose || locked || event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
    }}
    onCancel={event => { event.preventDefault(); if (event.target === event.currentTarget && !locked) onClose(); }}>{children}</dialog>, host);
}
