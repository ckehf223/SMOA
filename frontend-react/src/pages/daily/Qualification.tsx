import { useState } from 'react';
import { QualificationBadge } from '../../components/ui/QualificationBadge';
import { Dialog } from '../../components/ui/Dialog';
import { Button, LoadError, Notice } from '../../components/ui/basic';
import { useCurrentItem } from '../../hooks/useData';
import type { Row } from '../../types/common';
import { data, type Scope } from './shared';

const labels: Record<string,string> = { O:'합자 O', X:'비합 X', REVIEW:'검토 필요' };

export function DailyQualification({ target, decision, scope }: { target: Row; decision: string; scope: Scope }) {
  const [open, setOpen] = useState(false);
  const url = data + '/targets/' + encodeURIComponent(target.personId) + '/qualification?' + new URLSearchParams(Object.entries(scope).filter(([,value]) => value));
  return <>
    <QualificationBadge value={decision} aria-label={target.name+' 합자 참고 판별: '+(labels[decision] ?? '미판별')+' 근거 보기'}
      aria-haspopup="dialog" title="합자 판별 근거 보기" onClick={() => setOpen(true)} />
    {open && <Opinion key={url} name={target.name} url={url} close={() => setOpen(false)} />}
  </>;
}

function Opinion({ name, url, close }: { name: string; url: string; close: () => void }) {
  const query = useCurrentItem<Row>(url);
  return <Dialog label={name+' 합자 판별 근거'} className="daily-opinion-dialog" onClose={close} backdropClose>
    <header><h3>합자 판별 근거</h3><Button look="ghost" aria-label="닫기" data-autofocus onClick={close}>닫기</Button></header>
    <div className="daily-opinion-content" aria-live="polite">
      {query.error ? <LoadError error={query.error} retry={query.reload} /> : query.data ? <Reasons name={name} result={query.data} /> : <p role="status" className="muted">판별 근거를 불러오고 있습니다.</p>}
    </div>
  </Dialog>;
}

function Reasons({ name, result }: { name: string; result: Row }) {
  const find = (code: string) => (result.checks ?? []).find((row: Row) => row.code === code);
  const age = find('AGE'), travel = find('TRAVEL') ?? find('TRAVEL_SOURCE'), field = find('FIELD'), issue = find('DISABLED') ?? find('CONFIG');
  const ageText = [age?.detail].filter(Boolean);
  if (result.koreanAge != null && !age?.detail?.includes(result.koreanAge+'세')) ageText.unshift('신청일 기준 한국나이 '+result.koreanAge+'세');
  const changed = result.finalDecision && result.automaticDecision && result.finalDecision !== result.automaticDecision;
  function section(title: string, check: Row | undefined, details: string[], advice = false) {
    return <section className="daily-opinion-check">
      <div className="daily-opinion-line"><h4>{title}</h4>{check && <QualificationBadge kind={advice?'advice':'check'} value={check.verdict} />}</div>
      {details.length ? details.map(text => <p key={text}>{text}</p>) : <p className="muted">저장된 근거가 없습니다.</p>}
      {advice && <p className="muted">시간 확보 가능성에 대한 참고 의견으로, 합자 판정에는 반영되지 않습니다.</p>}
    </section>;
  }
  return <>
    <section className="daily-opinion-summary">
      <div className="daily-opinion-line"><strong>{name}</strong>{result.finalDecision && <span className="muted">관리자 최종 판정</span>}<QualificationBadge value={result.decision} /></div>
      {result.referenceDate && <p className="muted">신청일 {result.referenceDate} 기준</p>}
      {changed && <><div className="daily-opinion-line muted"><span>자동 판별</span><QualificationBadge value={result.automaticDecision} /></div><p className="muted">아래 항목은 자동 판별 당시의 근거입니다.</p></>}
    </section>
    {issue || !(age || travel || field) ? <Notice>{issue?.detail || '저장된 항목별 판별 근거가 없습니다.'}</Notice> : <>
      {section('나이',age,ageText)}
      {section('거주지',travel,[...new Set([find('TRAVEL')?.detail,find('TRAVEL_SOURCE')?.detail].filter(Boolean))])}
      {section('학과·직종 참고 의견',field,[field?.detail].filter(Boolean),true)}
    </>}
  </>;
}
