import assert from 'node:assert/strict';
import test from 'node:test';
import { manpikText } from '../frontend/assets/modules/calling-manpik.js';

test('만픽 추출은 아홉 칸과 통화에서 확인한 내용만 요청 순서로 표시한다', () => {
  const text = manpikText({ foundDate:'2026-12-15',targetName:'가상대상',introducerName:'가상인도',sexCode:'여',
    ageText:'19',residence:'동네',preferredPlace:'신청서 장소',consultTopic:'수업',phone:'비공개',
    latestAttempt:{date:'2026-12-21',time:'14:00',caller:'담당자',notes:'첫 줄\n둘째 줄',
      details:{schoolWork:'가상학교',mbti:'INFP',preferredPlace:'역 앞'}} });
  assert.equal(text, ['12/15 | 가상대상 | 가상인도 | 여 | 19살 | 동네 | 가상학교 | INFP | 수업','',
    'ㅇ 일시: 12/21 월 14시','ㅇ 장소: 역 앞','ㅇ 콜링자: 담당자','ㅇ 특이사항: 첫 줄','둘째 줄'].join('\n'));
});

test('누락 항목은 대시로 두고 기존 나이 단위와 분을 보존한다', () => {
  const text = manpikText({ ageText:'20살',preferredPlace:'기존 장소',latestAttempt:{date:'2027-01-03',time:'09:30'} });
  assert.equal(text.split('\n')[0],'- | - | - | - | 20살 | - | - | - | -');
  assert.ok(text.includes('01/03 일 9시 30분\nㅇ 장소: -'));
});
