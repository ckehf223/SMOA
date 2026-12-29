// 업무 탭마다 조회 캐시가 별도다. 다른 탭에 보낼 대상자 정보 없이 저장 시점만 기억한다.
let lastSave = 0;
export const targetsChangedAt = () => lastSave;
export function markTargetsChanged() { lastSave = Date.now(); }
