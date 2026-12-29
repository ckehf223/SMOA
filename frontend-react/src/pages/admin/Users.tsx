import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { ActionButton } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { column } from '../../components/report/Report';
import { Badge, Button, Field, Notice } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import { useReport } from '../../hooks/useData';
import { useMe } from '../../hooks/useSession';
import type { Row } from '../../types/common';
import { AdminDialog, AdminStatus, Directory, StateBadge } from './shared';

const base = '/api/admin/accounts', url = (account: Row, path = '') => `${base}/${encodeURIComponent(account.id)}${path}`;

export default function Users() {
  const me = useMe(), accounts = useReport<Row[]>(base), packages = useReport<Row[]>('/api/admin/packages'), policy = useReport<Row>('/api/auth/otp-policy');
  const [editing, setEditing] = useState<Row | null>(null), [resetting, setResetting] = useState<Row | null>(null), [issued, setIssued] = useState<{ username: string; secret: string } | null>(null);
  const rows = accounts.data ?? [], required = policy.data?.required === true, groups = new Map<string, string>((packages.data ?? []).map(item => [item.packageId, item.name]));
  for (const account of rows) for (const item of account.packages || [{ packageId: account.packageId, name: account.packageName }]) if (!groups.has(item.packageId)) groups.set(item.packageId, item.name);
  const protectedText = (row: Row) => row.id === me.accountId ? '본인 계정은 삭제할 수 없습니다.' : row.username.toLowerCase() === 'admin' ? '최종 관리자 계정은 보호됩니다.' : '';
  return <Page bodyClass="identity-admin"><AdminStatus queries={[accounts, packages]}>{accounts.data && packages.data && <Directory program="users" entity="계정" rows={rows} fields={row => [row.username, row.displayName, row.packageName]} groups={[...groups]} addLabel="계정 추가" onAdd={() => setEditing({})}
    columns={[column('username', '로그인 ID', undefined, { className: 'mobile-record-primary' }), column('displayName', '표시명'), column('packageName', '권한 패키지'), column('active', '상태', row => <span><StateBadge active={row.active} />{row.passwordChangeRequired && <> <Badge kind="warn">비밀번호 변경 대기</Badge></>}</span>),
      ...(required && rows.some(row => typeof row.otpEnrolled === 'boolean') ? [column<Row>('otp', 'OTP', row => <Badge kind={row.otpEnrolled ? 'ok' : 'warn'}>{row.otpEnrolled ? '등록 완료' : '등록 대기'}</Badge>)] : []),
      column('actions', '관리', row => <div className="actions"><Button look="small" aria-label={row.username + ' 수정'} onClick={() => setEditing(row)}>수정</Button><Button look="small" aria-label={row.username + ' 비밀번호 초기화'} onClick={() => setResetting(row)}>비밀번호 초기화</Button>
        <ActionButton look="small danger" aria-label={row.username + ' 삭제'} disabled={!!protectedText(row)} title={protectedText(row) || '기존 업무 기록은 보존됩니다.'} confirm={`${row.username} (${row.displayName}) 계정을 삭제할까요?\n로그인과 기존 세션이 종료되며, 작성한 업무 기록은 보존됩니다.`} success="계정을 삭제했습니다." onDone={accounts.reload} run={() => api.write('DELETE', url(row))}>삭제</ActionButton>
        {required && row.active && row.otpEnrolled !== true && row.id !== me.accountId && <ActionButton look="small" aria-label={row.username + ' OTP 등록 키 발급'} confirm={`${row.username} 계정의 OTP 등록 키를 발급하시겠습니까?`} run={async () => { const result = await api.write<Row>('POST', url(row, '/otp'));
          if (typeof result?.secret !== 'string' || !/^[A-Z2-7]{16,128}$/.test(result.secret)) throw new Error('OTP 등록 키를 확인할 수 없습니다.'); setIssued({ username: row.username, secret: result.secret }); }}>OTP 등록 키 발급</ActionButton>}</div>, { sort: false })]} />}
    </AdminStatus>{editing && packages.data && <AccountForm account={editing.id ? editing : null} packages={packages.data} onClose={() => setEditing(null)} onDone={accounts.reload} />}
    {resetting && <AdminDialog title={`비밀번호 초기화 · ${resetting.username}`} submitLabel="초기화" success="비밀번호를 초기화했습니다." onDone={accounts.reload} onClose={() => setResetting(null)} task={() => api.write('PUT', url(resetting, '/password'), {})}><Notice kind="warn">초기화하면 이 계정의 로그인 세션이 모두 종료됩니다.</Notice>
      <Notice>지정된 초기 비밀번호로 재설정됩니다. 사용자는 로그인 후 비밀번호를 변경하고 다시 로그인해야 합니다.</Notice></AdminDialog>}{issued && <OtpKey {...issued} onClose={() => setIssued(null)} />}</Page>;
}
function AccountForm({ account, packages, onClose, onDone }: { account: Row | null; packages: Row[]; onClose: () => void; onDone: () => void }) {
  const usable = packages.filter(item => item.active), stored: string[] = account?.packageIds || (account ? [account.packageId] : usable.length ? [usable[0].packageId] : []), names = new Map((account?.packages || []).map((item: Row) => [item.packageId, item.name]));
  const [selected, setSelected] = useState(stored), options = [...stored.filter(id => !usable.some(item => item.packageId === id)).map(id => ({ packageId: id, name: `${names.get(id) || id} (비활성)` })), ...usable] as Row[];
  return <AdminDialog title={account ? `계정 수정 · ${account.username}` : '계정 추가'} success="계정을 저장했습니다." onClose={onClose} onDone={onDone} task={async form => { const data = new FormData(form), body = { displayName: String(data.get('displayName')), active: data.has('active'), packageIds: selected };
    if (!selected.length) throw new Error('권한 패키지를 하나 이상 선택해 주세요.'); return account ? api.write('PATCH', url(account), body) : api.write('POST', base, { username: String(data.get('username')).trim(), ...body }); }}>
    <div className="grid2"><Field label="로그인 ID"><input name="username" maxLength={32} autoComplete="off" defaultValue={account?.username} disabled={!!account} autoFocus={!account} /></Field><Field label="표시명"><input name="displayName" maxLength={50} defaultValue={account?.displayName} autoFocus={!!account} /></Field>
      <div className="field"><span className="field-label">권한 패키지(여러 개 선택)</span><div className="check-list" role="group" aria-label="권한 패키지 선택">{options.map(item => <label key={item.packageId}><input type="checkbox" checked={selected.includes(item.packageId)} onChange={event => { const next = event.target.checked ? [...selected, item.packageId] : selected.filter(id => id !== item.packageId);
        setSelected([...stored.filter(id => next.includes(id)), ...options.map(option => option.packageId as string).filter(id => next.includes(id) && !stored.includes(id))]); }} /> {item.name}</label>)}</div></div></div>
    <Notice>선택한 패키지에서 허용한 화면과 동작을 합쳐 적용합니다. 조회·저장·내보내기는 각각 허용된 구역 범위에서 사용할 수 있습니다.</Notice>{!account && <Notice>초기 비밀번호가 자동 설정됩니다. 사용자는 첫 로그인 후 비밀번호를 변경해야 합니다.</Notice>}
    <div className="check-list"><label><input type="checkbox" name="active" defaultChecked={account?.active ?? true} /> 사용(활성)</label></div></AdminDialog>;
}
function OtpKey({ username, secret, onClose }: { username: string; secret: string; onClose: () => void }) {
  useEffect(() => { window.addEventListener('pagehide', onClose); return () => window.removeEventListener('pagehide', onClose); }, [onClose]);
  return <Dialog className="otp-key-dialog panel" labelledBy="otp-key-title" onClose={onClose}><h3 id="otp-key-title">OTP 등록 키</h3><p>{username} 계정의 사용자에게 안전한 경로로 전달해 주세요.</p><code className="otp-registration-key" aria-label="OTP 등록 키">{secret}</code>
    <ol><li>인증 앱에서 계정을 추가하고 설정 키를 직접 입력합니다.</li><li>시간 기반으로 설정하고 30초마다 바뀌는 6자리 코드를 확인합니다.</li><li>SMOA에 로그인하면 등록이 완료됩니다.</li></ol><div className="row"><Button look="primary" onClick={onClose}>닫기</Button></div></Dialog>;
}
