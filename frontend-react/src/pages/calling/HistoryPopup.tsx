import type { ReactNode } from 'react';
import { Button } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import './history-popup.css';

interface Props {
  anchor: HTMLElement;
  title: string;
  children: ReactNode;
  onClose: () => void;
}

/** 통화·배분 이력은 버튼 옆에서 열고, 제목을 고정해 긴 목록도 끌어 옮길 수 있게 한다. */
export function HistoryPopup({ anchor, title, onClose, children }: Props) {
  return <Dialog anchor={anchor} preferSide repositionOnResize backdropClose className="panel calling-history-dialog" label={title} onClose={onClose}>
    <header className="calling-history-head" data-popover-drag title="제목을 끌어 창 이동">
      <h3>{title}</h3>
      <Button look="small" onClick={onClose} title="닫기">닫기</Button>
    </header>
    <div className="calling-history-scroll">{children}</div>
  </Dialog>;
}
