import { Activity, lazy, Suspense, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage, hasPendingSubmission } from '../../api/client';
import { DisplayControls } from '../../components/layout/DisplayControls';
import { Page } from '../../components/layout/Page';
import { Button, Field, LoadError, Notice, Select, StatusTabs } from '../../components/ui/basic';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { toast } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { useMe, useProgram } from '../../hooks/useSession';
import { useTabSearch } from '../../hooks/useWorkspace';
import type { Row } from '../../types/common';
import { QualificationSettings } from './QualificationSettings';
import { ViewerSettings } from './ViewerSettings';
import './settings.css';

const Telegram = lazy(() => import('../after/Telegram'));
const sections = [['general', '일반 설정'], ['sharing', '신청서 공유'], ['telegram', '텔레그램 연동']] as const;

const url = '/api/programs/settings/data/week-start', weekdays = [...'일월화수목금토'].map((day, index) => [index, day + '요일'] as const);

export default function Settings() {
  const { me, programId } = useProgram(), search = useTabSearch();
  const canRead = (id: string) => me.permissions[id]?.access && me.permissions[id]?.read;
  const general = programId === 'settings';
  const telegram = me.admin && me.menus.some(m => m.programId === 'telegramSettings') &&
    canRead('telegramSettings') && canRead('afterAll');
  const tabs = sections.filter(([key]) => key === 'general' ? general : key === 'telegram' ? telegram : me.admin);
  const [tab, setTab] = useState<string>(() => telegram && (search.get('tab') === 'telegram' || !general)
    ? 'telegram' : tabs[0][0]);
  const change = (next: string) => {
    if (hasPendingSubmission()) { toast('저장한 뒤 이동해 주세요.', 'info'); return; }
    setTab(next);
  };
  return <Page bodyClass="settings-body">
    {tabs.length > 1 && <StatusTabs tabs={tabs} value={tab} onChange={change} label="설정 항목" className="settings-tabs"
      icons={{ general: 'settings', sharing: 'file', telegram: 'send' }} />}
    {general && <Activity mode={tab === 'general' ? 'visible' : 'hidden'}><GeneralSettings /></Activity>}
    {me.admin && tab === 'sharing' && <ViewerSettings />}
    {telegram && tab === 'telegram' && <Suspense fallback={<Notice>연동 상태를 확인하고 있습니다.</Notice>}><Telegram /></Suspense>}
  </Page>;
}

function GeneralSettings() {
  const me = useMe(), menu = me.menus.find(item => item.programId === 'programs'), query = useReport<Row>(url);
  return <><section className="panel settings-display"><h3><Icon name="settings" />내 화면 설정</h3><div className="top-status"><DisplayControls id="settings-display" /></div></section>
    <section className="panel settings-panel">{query.data ? <WeekStart key={query.data.revision} settings={query.data} reload={query.reload} /> : query.error ? <LoadError error={query.error} retry={query.reload} /> : <Notice>주 시작 요일을 조회하는 중입니다.</Notice>}</section>
    {menu && <ProgramLink to="programs" className="btn settings-menu"><Icon name="flow" />{menu.name}</ProgramLink>}<QualificationSettings /></>;
}
function WeekStart({ settings, reload }: { settings: Row; reload: () => void }) {
  const { permission } = useProgram(), canWrite = settings.writable && permission.write, [value, setValue] = useState(String(settings.weekStart)), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null);
    try { await api.write('PUT', url, { weekStart: Number(value), revision: settings.revision }); toast('주 시작 요일을 저장했습니다.', 'ok'); reload(); } catch (failure) { setError(failure); }
    setBusy(false);
  }
  return <><h3>기간 집계 설정</h3><form onSubmit={submit}><Field label="주 시작 요일" hint="대시보드와 콜링의 주별 조회에 적용합니다."><Select name="weekStart" value={value} disabled={!canWrite || busy} options={weekdays} onValue={setValue} /></Field>
    {canWrite && <div className="actions"><Button look="primary" type="submit" icon="check" disabled={busy}>설정 저장</Button></div>}<div role="status">{error !== null && <Notice kind="error">{errorMessage(error)}</Notice>}{error instanceof ApiError && error.status === 409 && <Button onClick={reload}>다시 조회</Button>}</div></form></>;
}
