import { useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../../api/client';
import { DisplayControls } from '../../components/layout/DisplayControls';
import { Page } from '../../components/layout/Page';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { toast } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { useMe, useProgram } from '../../hooks/useSession';
import type { Row } from '../../types/common';
import { QualificationSettings } from './QualificationSettings';

const url = '/api/programs/settings/data/week-start', weekdays = [...'일월화수목금토'].map((day, index) => [index, day + '요일'] as const);

export default function Settings() {
  const me = useMe(), menu = me.menus.find(item => item.programId === 'programs'), query = useReport<Row>(url);
  return <Page><section className="panel settings-display"><h3><Icon name="settings" />내 화면 설정</h3><div className="top-status"><DisplayControls id="settings-display" /></div></section>
    <section className="panel settings-panel">{query.data ? <WeekStart key={query.data.revision} settings={query.data} reload={query.reload} /> : query.error ? <LoadError error={query.error} retry={query.reload} /> : <Notice>주 시작 요일을 조회하는 중입니다.</Notice>}</section>
    {menu && <ProgramLink to="programs" className="btn settings-menu"><Icon name="flow" />{menu.name}</ProgramLink>}<QualificationSettings /></Page>;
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
