import '@legacy-css/after-telegram.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client';
import { SPRING_BUILD, READ_ONLY_MESSAGE } from '../../api/readonly';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { normalizeDay } from '../../lib/dates';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';

const path = '/api/admin/after-telegram', Hint = ({ children }: { children: ReactNode }) => <p className="muted">{children}</p>, Actions = ({ children }: { children: ReactNode }) => <div className="actions">{children}</div>;
interface Ask { message: string; label: string; action: string; data?: Row }

export default function Telegram() {
  const query = useQuery({ queryKey: ['report', path], gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => api.get<Row>(path, { signal }) });
  const [posted, setPosted] = useState<Row | null>(null), state = posted ?? query.data;
  const refresh = () => { setPosted(null); void query.refetch(); };
  return <div className="after-telegram">{query.error && !state ? <LoadError error={query.error} retry={refresh} /> : !state ? <p className="muted">연동 상태를 확인하고 있습니다.</p>
    : <Console key={[state.version, state.commentLimit, state.sendTime, state.target].join()} state={state} onState={setPosted} refresh={refresh} />}</div>;
}

function Console({ state, onState, refresh }: { state: Row; onState: (state: Row) => void; refresh: () => void }) {
  const [ask, setAsk] = useState<Ask | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [limit, setLimit] = useState(String(state.commentLimit)), [time, setTime] = useState<string>(state.sendTime), [target, setTarget] = useState<string>(state.target || state.groupId || state.userId || ''), token = useRef<HTMLInputElement>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    // 일회용 연동 링크는 10분 뒤 만료된다. 연동 대기 중에는 아래 poll이 갱신한다.
    if (!state.expires || busy || waiting) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const next = await api.get<Row>(path, { signal: controller.signal });
        if (!controller.signal.aborted) onState(next);
      } catch (failure) {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      }
    }, Math.max(5000, state.expires - Date.now() + 1000));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [state, busy, waiting, onState]);
  useEffect(() => {
    if (!waiting || !SPRING_BUILD) return;
    const controller = new AbortController();
    let checking = false;
    const poll = async () => {
      if (document.hidden || checking || controller.signal.aborted) return;
      checking = true;
      window.clearTimeout(timer);
      try {
        const next = await api.post<Row>(path, { action: 'poll', version:state.version }, { signal:controller.signal });
        if (controller.signal.aborted) return;
        if (next.version !== state.version || next.expires !== state.expires) {
          setWaiting(false); onState(next);
        } else timer = window.setTimeout(poll, 2400);
      } catch (failure) {
        if (!controller.signal.aborted) { setWaiting(false); setError(errorMessage(failure)); }
      } finally { checking = false; }
    };
    let timer = window.setTimeout(poll, 1400);
    window.addEventListener('focus', poll, { signal:controller.signal });
    document.addEventListener('visibilitychange', poll, { signal:controller.signal });
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [waiting, state.version, state.expires, onState]);
  async function send(action: string, data: Row = {}) {
    if (busy) return;
    setWaiting(false); setBusy(true); setError('');
    try { onState(await api.write<Row>('POST', path, { action, version: state.version, ...data })); } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false); setAsk(null);
  }
  const link = (label: string, url: string) => SPRING_BUILD && /^https:\/\/t\.me\//i.test(url)
    ? <a className="btn primary" onClick={() => { setError(''); setWaiting(true); }} href={url} target="_blank" rel="noopener noreferrer">{label}</a>
    : <Button look="primary" disabled={!url} onClick={() => setError(READ_ONLY_MESSAGE)}>{label}</Button>, check = <Button onClick={() => SPRING_BUILD ? void send('poll') : refresh()}>상태 새로고침</Button>, limitValue = /^\d+$/.test(limit) ? Number(limit) : null;
  const rooms = [{ id: state.userId, title: '내 텔레그램' }, ...(state.groupId ? [{ id: state.groupId, title: state.groupTitle }] : [])], room = rooms.find(item => item.id === target), group = `${state.groupTitle} (${state.groupId})`, unchanged = state.enabled && state.target === target && time === state.sendTime && limitValue === state.commentLimit;
  const setup = <><strong>SMOA 알림봇 최초 등록</strong><Hint>총관리자가 전용 봇을 한 번 등록하면 다음부터는 텔레그램에서 시작만 누르면 됩니다.</Hint>{!state.available ? <Hint>암호화 저장소가 설정된 서버에서 봇을 등록할 수 있습니다.</Hint> : <><ol><li><a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">텔레그램 @BotFather 열기 ↗</a>에서 /newbot을 보냅니다.</li><li>이름은 SMOA 알림봇, 사용자 이름은 bot으로 끝나는 고유한 영문 이름으로 정합니다.</li><li>받은 토큰을 아래에 붙여 넣고 등록합니다.</li></ol>
    <Field label="봇 토큰" hint="전용 봇만 사용하세요. 토큰은 암호화해 저장하며 다시 표시하지 않습니다."><input ref={token} type="password" autoComplete="off" maxLength={130} placeholder="BotFather가 발급한 전용 봇 토큰" /></Field><Actions><Button look="primary" onClick={() => { const value = token.current!.value.trim(); token.current!.value = ''; void send('register', { token: value }); }}>알림봇 등록</Button></Actions></>}</>;
  const connect = <><Actions>{link('텔레그램 연동하기', state.startUrl)}{check}</Actions><Hint>연동하기를 누른 뒤 텔레그램에서 시작(Start)을 눌러 주세요. 돌아와 상태 새로고침을 누르면 연동 결과를 확인합니다.</Hint><Hint>개인 계정 로그인 없이 텔레그램 ID만 연결합니다. 일회용 연동 링크는 10분간 유효하며 다른 사람과 공유하지 마세요.</Hint>
    <Actions><Button look="small" onClick={() => setAsk({ message: '저장한 전용 봇 토큰을 삭제합니다. 다시 쓰려면 토큰을 등록해야 합니다.', label: '봇 등록 해제하기', action: 'remove' })}>봇 등록 해제</Button></Actions></>;
  const connected = <><strong>연동됨 · 텔레그램 ID {state.userId}</strong><Actions><Button look="primary" onClick={() => setAsk({ message: '기존 계정과 발송 대화방을 해제하고 발송을 중지합니다. 이어서 새 계정으로 연동해 주세요.', label: '계정 바꾸기', action: 'unlink' })}>연동된 텔레그램 계정 바꾸기</Button>{check}<Button onClick={() => setAsk({ message: '자동 발송을 중지하고 계정과 대화방 연결을 삭제합니다. 봇은 등록된 상태로 유지됩니다.', label: '연동 해제하기', action: 'unlink' })}>연동 해제</Button></Actions><Hint>다른 계정으로 바꿀 때도 텔레그램에서 시작을 눌러 주세요.</Hint>
    <h3 className="tg-divider">발송 대화방</h3>{state.target && <div className="tg-target">{state.enabled ? '발송 중' : '중지됨'} · {state.title} ({state.target})</div>}{state.lastDay && <Hint>{[state.lastDay, state.lastTime, '·', state.lastResult].filter(Boolean).join(' ')}</Hint>}{state.nextCheck && <Hint>다음 발송 예정 · {state.nextCheck}</Hint>}{state.enabled && <Actions><Button onClick={() => void send('pause')}>자동 발송 중지</Button></Actions>}
    {state.groupId && state.target !== state.groupId && <strong>연결된 그룹 · {group}</strong>}{(state.groupUrl || state.groupId) && <Actions>{state.groupUrl && link(state.groupId ? '다른 그룹 연결' : '텔레그램 그룹 연결', state.groupUrl)}{state.groupId && <Button onClick={() => setAsk({ message: `SMOA에서 ‘${group}’ 연결을 해제합니다. ${state.target === state.groupId && state.enabled ? '이 그룹으로 보내던 자동 발송도 중지됩니다.' : '개인 계정과 개인 발송 설정은 유지됩니다.'} 봇을 그룹에서 내보내려면 텔레그램에서 직접 진행해 주세요.`, label: '그룹 연결 해제하기', action: 'unlinkGroup', data: { target: state.groupId } })}>그룹 연결 해제</Button>}</Actions>}
    <Hint>{state.groupUrl ? '연동한 계정으로 그룹을 선택하고 봇을 일반 멤버로 추가하세요. 새 그룹을 연결하면 자동 발송이 꺼집니다.' : '그룹 발송은 BotFather에서 그룹 참여를 허용한 봇으로 등록해 주세요.'}</Hint>
    <Field label="발송할 대화방"><Select value={target} options={rooms.map(item => [item.id, `${item.title} (${item.id})`] as const)} onValue={setTarget} /></Field><div className="tg-schedule"><Field label="매일 발송 시간 (한국 시간)"><input type="time" step={60} required value={time} onChange={event => setTime(event.target.value)} /></Field><Field label="랜덤 사후 최대 인원"><input type="number" min={0} max={2147483647} step={1} inputMode="numeric" required value={limit} onChange={event => setLimit(event.target.value)} /></Field></div>
    <Actions><Button look="small" onClick={() => setTime(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + 120_000)))}>2분 뒤</Button><Button look="small" onClick={() => setTime('23:29')}>기본값 23:29</Button></Actions><Hint>최대 인원을 0으로 설정하면 랜덤 사후를 제외합니다. 사후가 없는 날은 발송하지 않습니다.</Hint><Hint>‘2분 뒤’는 매일 발송 시간을 바꿉니다. 한 번만 보내려면 테스트 발송을 이용하세요.</Hint>
    {state.processedToday && <Hint>오늘은 이미 발송을 시도했습니다. 시간을 바꿔도 다음 발송은 내일입니다.</Hint>}<Actions><Button look="primary" disabled={!time || limitValue === null || !room || unchanged} onClick={() => setAsk({ message: `${state.name}이 매일 ${time}(한국 시간)에 ‘${room!.title}’ (${room!.id})에 이름과 사후 내용이 포함된 종합 현황을 보냅니다. ${limitValue === 0 ? '랜덤 사후는 제외합니다.' : `랜덤 사후는 최대 ${limitValue}명입니다.`}${state.processedToday ? ' 오늘은 이미 발송을 시도해 내일부터 적용됩니다.' : ''}`, label: state.enabled ? '변경 저장' : '자동 발송 켜기', action: 'enable', data: { target: room!.id, sendTime: time, commentLimit: limitValue } })}>{state.enabled ? '발송 설정 변경' : '자동 발송 설정'}</Button></Actions></>;
  return <div className="tg-grid" inert={busy}><section className="panel"><div className="tg-line"><h3>매일 {state.sendTime} · 한국 시간</h3><span className={`tg-state${state.enabled ? ' on' : ''}`}>{state.enabled ? '자동 발송 중' : '발송 꺼짐'}</span></div>{waiting && <Hint>텔레그램에서 진행해 주세요. 연결되면 이 화면이 자동으로 바뀝니다.</Hint>}{error && <><Notice kind="error">{error}</Notice><Button look="small" onClick={refresh}>상태 다시 확인</Button></>}
    <div className="tg-controls">{ask ? <><p>{ask.message}</p><Actions><Button look="primary" onClick={() => void send(ask.action, ask.data)}>{ask.label}</Button><Button autoFocus onClick={() => setAsk(null)}>취소</Button></Actions></> : !state.username ? setup : <><div className="tg-bot">{state.name} · @{state.username}</div>{state.userId ? connected : connect}</>}</div></section><Preview state={state} limit={limitValue} onBusy={setBusy} /></div>;
}

function Preview({ state, limit, onBusy }: { state: Row; limit: number | null; onBusy: (busy: boolean) => void }) {
  const [day, setDay] = useState<string>(state.today), [chosen, setChosen] = useState<string>(state.userId ?? ''), [confirming, setConfirming] = useState(false), [result, setResult] = useState<{ kind: 'success' | 'error'; text: string } | null>(null), [copied, setCopied] = useState(''), sample = useRef<HTMLPreElement>(null), [request, setRequest] = useState({ day, limit });
  useEffect(() => { setConfirming(false); setResult(null); setCopied(''); const timer = setTimeout(() => setRequest({ day, limit }), 200); return () => clearTimeout(timer); }, [day, limit]);
  const valid = !!normalizeDay(request.day) && request.limit !== null, query = useQuery({ queryKey: ['report', path, 'preview', request], enabled: valid, queryFn: ({ signal }) => api.get<Row>(path + '/preview' + queryString({ day: request.day, commentLimit: request.limit }), { signal }) }), data = query.data, same = request.day === day && request.limit === limit && !query.isFetching && data?.day === day, usable = same && data!.people !== 0;
  const text = !day ? '미리 볼 날짜를 선택해 주세요.' : limit === null ? '랜덤 사후 최대 인원에 0 이상의 정수를 입력해 주세요.' : query.error && !query.isFetching ? errorMessage(query.error) : !same ? '사후를 집계하고 있습니다.' : usable ? data!.text : day + '에 제출된 사후가 없어 발송하지 않습니다.';
  const rooms = state.userId ? [[state.userId, `내 텔레그램 (${state.userId})`] as const, ...(state.groupId ? [[state.groupId, `${state.groupTitle} (${state.groupId})`] as const] : [])] : [];
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied('복사했습니다.'); } catch { const range = document.createRange(); range.selectNodeContents(sample.current!); getSelection()?.removeAllRanges(); getSelection()?.addRange(range); setCopied('선택한 내용을 복사해 주세요.'); }
  }
  async function send() {
    onBusy(true);
    try { const sent = await api.write<Row>('POST', path + '/test-send', { day, commentLimit: limit, previewKey: data!.previewKey, version: state.version, target: chosen }); setResult({ kind: 'success', text: `${sent.day} 사후를 ‘${sent.destination}’에 보냈습니다.` }); } catch (failure) { setResult({ kind: 'error', text: errorMessage(failure) }); }
    setConfirming(false); onBusy(false);
  }
  return <section className="panel"><div className="tg-line"><h3>사후 미리보기 · 테스트</h3><Button look="small" disabled={!usable} onClick={() => void copy()}>내용 복사</Button></div><Field label="사후 날짜"><DateInput label="사후 날짜" value={day} required onChange={setDay} /></Field><Actions><Button look="small" onClick={() => setDay(state.today)}>오늘</Button><Button look="small" onClick={() => void query.refetch()} disabled={!valid}>다시 조회</Button></Actions>
    {copied && <span role="status" className="muted">{copied}</span>}<pre ref={sample} tabIndex={0}>{text}</pre>{state.userId && <div className="tg-test"><Field label="테스트 발송 대화방"><Select value={chosen} options={rooms} onValue={value => { setChosen(value); setConfirming(false); setResult(null); }} /></Field><Hint>선택한 날짜의 미리보기를 한 번 보냅니다. 자동 발송 설정과 발송 기록은 그대로 유지됩니다.</Hint><Actions><Button look="primary" disabled={!usable || !data?.previewKey} onClick={() => { setResult(null); setConfirming(true); }}>테스트 발송</Button></Actions>
      <div className="tg-test-feedback" aria-live="polite">{confirming ? <><p>{day} 사후를 ‘{rooms.find(([id]) => id === chosen)?.[1]}’에 실제로 전송합니다.{chosen === state.groupId && ' 그룹 멤버 모두에게 보입니다.'}</p><Actions><Button look="primary" autoFocus onClick={() => void send()}>지금 보내기</Button><Button onClick={() => setConfirming(false)}>취소</Button></Actions></> : result && <Notice kind={result.kind}>{result.text}</Notice>}</div></div>}
    <Hint>참여 인원은 중복을 빼고, 시간과 본인 찾기는 두 역할의 제출분을 합산합니다. 랜덤 사후는 당일 작성자 중 한 사람당 한 건씩 뽑습니다.</Hint></section>;
}
