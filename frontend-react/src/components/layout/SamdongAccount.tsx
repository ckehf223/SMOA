import { useEffect, useRef, useState } from 'react';
import { openSamdongAccount } from '../../../../frontend/assets/js/samdong-account.js';
import type { Row } from '../../types/common';
import { SPRING_BUILD } from '../../api/readonly';
import { api, errorMessage } from '../../api/client';
import { Button, Notice } from '../ui/basic';
import { Dialog } from '../ui/Dialog';

// 계정 확인·연결·해제·대기 시간은 기존 앱의 검증된 절차를 함께 사용한다.
export function SamdongAccount({ onClose, onChange }: { onClose: () => void; onChange?: (state: Row) => void }) {
  const latest = useRef({ onClose, onChange });
  latest.current = { onClose, onChange };
  useEffect(() => {
    if (!SPRING_BUILD) return;
    const dialog = openSamdongAccount(api, (state: Row) => latest.current.onChange?.(state)) as HTMLDialogElement;
    const close = () => latest.current.onClose();
    dialog.addEventListener('close', close);
    return () => {
      dialog.removeEventListener('close', close);
      dialog.close();
    };
  }, []);
  return SPRING_BUILD ? null : <AccountPreview onClose={onClose} />;
}

function AccountPreview({ onClose }: { onClose: () => void }) {
  const [error, setError] = useState('');
  const request = (action: string) => void api.write('POST', '/api/auth/samdong', { action }).catch(failure => setError(errorMessage(failure)));
  return <Dialog onClose={onClose} className="panel samdong-account" label="내 텔레그램 연동">
    <header><h2>내 텔레그램 연동</h2><Button onClick={onClose}>닫기</Button></header>
    <p>현재 SMOA 계정에서 만픽 양식을 보낼 때 사용하는 삼동이(@samdong_bot) 전용 연결입니다.</p>
    <div className="samdong-controls">
      <p className="muted">텔레그램에서 시작을 누른 뒤 이 화면으로 돌아와 계정을 확인하세요. 개인 로그인이나 인증번호가 필요하지 않습니다.</p>
      <div className="actions"><Button look="primary" onClick={() => request('begin')}>텔레그램 연결하기</Button></div>
      <Button onClick={() => request('status')}>상태 새로고침</Button>
    </div>
    <div role="status">{error ? <Notice kind="error">{error}</Notice> : <Notice kind="warn">로컬 조회 전용 환경에서는 삼동이 연결 확인과 변경을 실행하지 않습니다.</Notice>}</div>
  </Dialog>;
}
