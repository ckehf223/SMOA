import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMeetingTime } from '../frontend/assets/modules/calling-details.js';

test('만남 시간은 24시간제 숫자와 시분을 읽고 잘못된 시간을 거부한다', () => {
  for (const [raw, expected] of Object.entries({ '0':'00:00','9':'09:00','19':'19:00','930':'09:30',
    '1930':'19:30','9:05':'09:05','23:59':'23:59','24':'','24:00':'','1960':'','9:9':'', '':'', '9000':'' }))
    assert.equal(normalizeMeetingTime(raw),expected);
});
import { samdongRequest } from '../frontend/assets/modules/calling-samdong.js';
import { manpikText, assignmentText } from '../frontend/assets/modules/calling-manpik.js';

test('만픽 추출은 아홉 칸과 통화에서 확인한 내용만 요청 순서로 표시한다', () => {
  const text = manpikText({ foundDate:'2026-12-15',targetName:'가상대상',introducerName:'가상인도',sexCode:'여',
    ageText:'19',residence:'동네',preferredPlace:'신청서 장소',consultTopic:'수업',phone:'비공개',
    latestAttempt:{date:'2026-12-21',time:'14:00',caller:'담당자',notes:'첫 줄\n둘째 줄',
      details:{meetingDate:'2026-12-25',meetingTime:'16:00',schoolWork:'가상학교',mbti:'INFP',preferredPlace:'역 앞'}} });
  assert.equal(text, ['12/15 | 가상대상 | 가상인도 | 여 | 19살 | 동네 | 가상학교 | INFP | 수업','',
    'ㅇ 일시: 12/25(금) 16시','ㅇ 장소: 역 앞','ㅇ 콜링자: 담당자','ㅇ 특이사항: 첫 줄','둘째 줄'].join('\n'));
});

test('만남 일정이 없으면 콜링 일시를 대신 쓰지 않고 대시로 둔다', () => {
  const text = manpikText({ ageText:'20살',preferredPlace:'기존 장소',latestAttempt:{date:'2027-01-03',time:'09:30'} });
  assert.equal(text.split('\n')[0],'- | - | - | - | 20살 | - | - | - | -');
  assert.ok(text.includes('ㅇ 일시: -\nㅇ 장소: -'));
  assert.doesNotMatch(text, /01\/03|9시|콜링 일시/);
});

test('만남 일시만 분까지 표시하고 콜링 일시는 생략한다', () => {
  const text = manpikText({latestAttempt:{date:'2026-12-21',time:'09:00',details:{meetingDate:'2026-12-25',meetingTime:'14:05'}}});
  assert.ok(text.includes('ㅇ 일시: 12/25(금) 14시 5분\nㅇ 장소:'));
  assert.doesNotMatch(text, /12\/21|9시|콜링 일시/);
});

test('만남 일자와 시간 중 하나만 입력하면 입력한 값만 추출한다', () => {
  const line = details => manpikText({latestAttempt:{date:'2026-12-21',time:'17:00',details}}).split('\n')[2];
  assert.equal(line({ meetingDate:'2026-12-25' }), 'ㅇ 일시: 12/25(금)');
  assert.equal(line({ meetingTime:'00:30' }), 'ㅇ 일시: 0시 30분');
});

test('차수별 개별 추출은 만픽이 아니어도 선택한 차수에서 입력한 정보만 쓴다', () => {
  const row = { foundDate:'2026-12-11', targetName:'가상대상', introducerName:'가상인도', phone:'연락처',
    notes:'시트 원문', preferredPlace:'신청서 장소', latestAttempt:{notes:'이후 기록'},
    roundResults:{1:{date:'2026-12-15', time:'09:30', result:'부재',caller:'통화자',notes:'선택 메모',
      details:{mbti:'ENFP', meetingTime:'13:05', preferredPlace:'역 앞'}}} };
  assert.equal(assignmentText(row,{code:'1',callerName:'배분자'}),
    '12/11 | 가상대상 | 가상인도 | ENFP\n\nㅇ 일시: 13시 5분\nㅇ 장소: 역 앞\nㅇ 콜링자: 배분자\nㅇ 특이사항: 선택 메모');
  assert.equal(assignmentText(row,{code:'2',callerName:'배분자'}),'12/11 | 가상대상 | 가상인도\n\nㅇ 콜링자: 배분자');
  assert.equal(assignmentText(row,{code:'1',callerName:'배분자'},{notes:'수정 중'}),
    '12/11 | 가상대상 | 가상인도\n\nㅇ 콜링자: 배분자\nㅇ 특이사항: 수정 중');
});

test('만픽 전송과 일괄 추출은 찾기 인도자와 해당 차수에 배분받은 콜링자를 구분한다', () => {
  const row = { targetName: '대상', sexCode:'FM', introducerName: '찾은 사람', assignedCallerName: '배분받은 사람',
    latestAttempt: { caller:'결과 입력자' } };
  const bulk = manpikText(row);
  assert.match(bulk, /대상 \| 찾은 사람/);
  assert.match(bulk, /ㅇ 콜링자: 배분받은 사람/);
  assert.doesNotMatch(bulk, /결과 입력자/);
  const single = assignmentText({ ...row, introducerName: '수정한 인도자' },
    { code: '2', callerName:'2차 배분자' }, row.latestAttempt);
  assert.equal(single, '대상 | 수정한 인도자 | 여\n\nㅇ 콜링자: 2차 배분자');
});

test('삼동이 전달은 선택한 차수와 조회 버전만 사용하고 배분과 내보내기의 권한 경로를 구분한다', () => {
  const row = { id: '7', rowVersion: 3, phone: '비공개', latestAttempt: { id:'latest' } };
  const saved = { id: 'earlier', rowVersion: '2', notes: '비공개' };
  const request = samdongRequest('callingDistribute', row, { stored:saved, roundCode:'2' });
  assert.equal(request.path, '/api/programs/callingDistribute/samdong/7');
  assert.deepEqual(request.selection, { rowVersion:3, roundCode:'2', attemptId:'earlier', attemptVersion:'2' });
  assert.equal(samdongRequest('callingAssign', row, { useExport:true }).path, '/api/programs/callingAssign/export/samdong/7');
  assert.equal(samdongRequest('callingSheetNotion', row, { useExport:true }).path, '/api/programs/callingSheetNotion/export/samdong/7');
});
