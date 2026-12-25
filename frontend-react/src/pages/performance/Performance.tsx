import { lazy } from 'react';
import { Page } from '../../components/layout/Page';
import { FilterHostProvider } from '../../components/report/Report';
import { StatusTabs } from '../../components/ui/basic';
import { useProgram } from '../../hooks/useSession';
import { useViewState } from '../../lib/viewState';
import { useState } from 'react';
import { FindingDetail } from './FindingDetail';
import { FullTime } from './FullTime';
import { Overview } from './Overview';
import { usePerformance } from './shared';

const Growth = lazy(() => import('../growth/Growth'));
const StageStrength = lazy(() => import('./StageStrength'));
const WeeklyTrend = lazy(() => import('../region/WeeklyTrend').then(module => ({ default: module.WeeklyTrend })));
const views: Record<string, [string, string][]> = {
  memberData: [['summary', '개인별 분석'], ['growth', '성장 분석'], ['findings', '찾기효율분석'], ['full-time', '전일자 전도현황']],
  classData: [['summary', '반별 분석'], ['growth', '성장 분석'], ['findings', '찾기효율분석']],
  stagePerformance: [['strength', '단계 강약 분석'], ['weekly-trend', '구역별 8주 추이'], ['summary', '단계별 실적']],
};

/** 개인별·반별 데이터와 단계 성과. 분석과 찾기효율 탭은 조회 조건을 같이 쓴다. */
export default function Performance() {
  const { programId } = useProgram(), shared = usePerformance(), tabs = views[programId];
  const [saved, setSaved] = useViewState(programId, 'performance.tab', tabs[0][0]);
  const [routed, setRouted] = useState(shared.view === 'growth' ? 'growth' : null);
  const asked = routed ?? saved, active = tabs.some(([key]) => key === asked) ? asked : tabs[0][0];
  return <Page bodyClass="report-view performance-analysis">
    <FilterHostProvider>{slot => <>{slot}<StatusTabs className="performance-history-tabs" tabs={tabs} value={active} label="조회 화면" onChange={key => { setRouted(null); setSaved(key); }} />
    <section role="tabpanel">{active === 'summary' ? <Overview {...shared} /> : active === 'findings' ? <FindingDetail {...shared} /> : active === 'full-time' ? <FullTime {...shared} />
      : active === 'growth' ? <Growth options={shared.options} districts={shared.districts} selection={shared.filters.applied} />
        : active === 'strength' ? <StageStrength /> : <WeeklyTrend />}</section></>}</FilterHostProvider></Page>;
}
export function FindingEfficiencyPage() {
  return <Page bodyClass="report-view performance-analysis"><FindingDetail {...usePerformance()} /></Page>;
}
