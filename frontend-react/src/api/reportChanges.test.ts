import { afterEach, expect, it, vi } from 'vitest';
import { changedSince, recordSave } from './reportChanges';

// 매 검사는 앞선 저장보다 나중에 연 화면에서 시작한다.
let clock = 100;
function beforeSave() {
  clock += 10;
  vi.spyOn(Date, 'now').mockReturnValue(clock);
  return clock - 1;
}
afterEach(() => { vi.restoreAllMocks(); });

it('활동 시간을 수정하면 연결된 사후·일보·통계만 다시 읽는다', () => {
  const opened = beforeSave();
  recordSave('/api/programs/activities/time-segments/1');
  for (const id of ['activities', 'afterAll', 'afterOrganizer', 'afterParticipant', 'dailyEvangelism', 'dashboard']) {
    const url = '/api/programs/' + id + '/page';
    expect(changedSince(url, opened)).toBe(true);
    expect(changedSince(url, clock + 1)).toBe(false);
    expect(changedSince(url, opened, true)).toBe(false);
  }
  expect(changedSince('/api/programs/callingStats/summary', opened)).toBe(false);
});

it('신청서 검토 및 대상자 변경은 다른 업무 탭에도 전달한다', () => {
  const opened = beforeSave();
  recordSave('/api/programs/applicationReview/items/1/review');
  expect(changedSince('/api/programs/yeobeakApplications/page', opened)).toBe(true);
  const next = beforeSave();
  recordSave('/api/programs/people/target-editor/items/1');
  expect(changedSince('/api/programs/dailyEvangelism/data/context', next)).toBe(true);
  expect(changedSince('/api/programs/callingManage/page', next)).toBe(true);
  expect(changedSince('/api/programs/people/page', 0)).toBe(false);
  expect(changedSince(null, next)).toBe(false);
});

it('미리보기·검사·내보내기는 화면을 다시 불러오지 않는다', () => {
  const opened = beforeSave();
  for (const action of ['preview-text', 'preview', 'inspect', 'export', 'context']) {
    recordSave('/api/programs/daily/workbook/' + action + '?page=1');
  }
  expect(changedSince('/api/programs/daily/workbook/analysis', opened)).toBe(false);
  expect(changedSince('/api/programs/activities/page', opened)).toBe(false);
});

it('명부·코드·주 시작 요일·계정 설정은 필요한 선택 목록과 관리 화면을 갱신한다', () => {
  const opened = beforeSave();
  recordSave('/api/admin/packages/1');
  expect(changedSince('/api/admin/accounts', opened)).toBe(true);
  expect(changedSince('/api/programs/people/options', opened, true)).toBe(false);
  recordSave('/api/programs/organization/data/members/1');
  expect(changedSince('/api/programs/people/options', opened, true)).toBe(true);
  const next = beforeSave();
  recordSave('/api/programs/codes/data/items/1');
  expect(changedSince('/api/programs/activities/options', next, true)).toBe(true);
  expect(changedSince('/api/auth/calendar', next, true)).toBe(false);
  recordSave('/api/programs/settings/data/week-start');
  expect(changedSince('/api/auth/calendar', next, true)).toBe(true);
});
