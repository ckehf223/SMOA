import { describe, it, expect } from 'vitest';
import { duplicateValues } from '@legacy/calling-row-menu.js';
import { newSheetPayload } from '../../src/pages/calling/sheet/newSheet';
import { callingReportText, reportRange } from '../../src/pages/calling/report';
import { isAllowedRequest } from '../../src/api/readonly';

const source = {
  id:'9', rowVersion:2, applicationId:'12', targetId:'14', assignedUserId:'16', rounds:[{ code:'1' }],
  roundResults:{ '1':{} }, attemptCount:1, targetName:' 가상대상 ', phone:'***-****-0000', phoneLast4:'0000',
  introducerName:'가상인도자', callStatus:'DONE', callResult:'부재', ageText:'24', residence:'가상동',
  regionCode:'R1', districtCode:'D1', consultTopic:'진로', sexCode:'여', preferredPlace:'가상역',
  manpikConfirmedAt:'2026-12-22', manpikInfo:'', notes:'가상메모', foundDate:'2026-12-21',
};

describe.each([false, true])('콜링 결과 보고 (주간 여부 %s)', weekly => {
  const range = reportRange('2026-12-23', weekly);

  it('빈 차수만 생략하고 연결이 없는 시도와 추가 차수는 표시한다', () => {
    const text = callingReportText({
      byRound: [
        { roundLabel: '5차', count: 1, successes: 1 },
        { roundLabel: '1차', count: 0, successes: 0 },
        { roundLabel: '2차', count: 3, successes: 0 },
        { roundLabel: '6차', count: 0, successes: 0 },
      ],
      connected: [{ caller: '가상콜러', introducer: '가상인도', personName: '가상대상' }],
      totals: { count: 4, successes: 1 },
    }, range);
    expect(text.split('\n').filter(line => line.startsWith('✔️'))).toEqual([
      '✔️2차콜링 3건 중 0건 연결', '✔️5차콜링 1건 중 1건 연결',
    ]);
    expect(text.includes('가상콜러/가상인도/가상대상')).toBe(!weekly);
    expect(text).toContain('🔺 총 4건 중 1건 연결 (25%)');
  });

  it('기록이 없으면 제목과 날짜 아래에 총계만 표시한다', () => {
    const text = callingReportText({ byRound: [], connected: [], totals: { count: 0, successes: 0 } }, range);
    expect(text.split('\n')).toEqual([expect.any(String), expect.stringMatching(/^날짜:/), '', '🔺 총 0건 중 0건 연결 (0%)']);
  });
});

describe('콜링시트 복제와 등록', () => {
  it('복제할 때 허용된 속성만 채우고 마스킹된 전화번호와 기존 연결을 제외한다', () => {
    const copied = duplicateValues(source, { contactKeyAvailable:true, propertyOptions:{ sexCode:[{value:'여'}] } }, ['부재']);
    expect(copied).toEqual({
      targetName:' 가상대상 ', regionCode:'R1', districtCode:'D1', introducerName:'가상인도자',
      foundDate:'2026-12-21', ageText:'24', residence:'가상동', notes:'가상메모', manpikConfirmedAt:'2026-12-22',
      manpikInfo:'', sexCode:'여', callResult:'부재',
    });
  });
  it('신규 요청은 폼에 원본 속성이 남아 있어도 허용된 필드와 새 구역만 전송한다', () => {
    const body = newSheetPayload({ ...source, district:'R2\u001fD2', phone:'' }, true);
    expect(body).toEqual({
      targetName:'가상대상', regionCode:'R2', districtCode:'D2', introducerName:'가상인도자',
      foundDate:'2026-12-21', ageText:'24', residence:'가상동', notes:'가상메모', manpikConfirmedAt:'2026-12-22T00:00:00',
      manpikInfo:'', sexCode:'여', callResult:'부재', preferredPlace:'가상역', consultTopic:'진로',
    });
    const basic = newSheetPayload({ ...source, district:'', phone:'', callStatus:'NEW' }, false);
    expect(basic).toMatchObject({ callStatus:'NEW', regionCode:null, districtCode:null });
    expect(basic).not.toHaveProperty('callResult');
  });
  it('로컬 비교 환경에서는 복제·결과 색상 변경·배분을 모두 차단한다', () => {
    for (const [method, path] of [['POST','callingSheetNotion/items'], ['PUT','callingSheetNotion/notion/result-colors'],
      ['PUT','callingDistribute/result-colors'], ['POST','callingAssign/assignments']]) {
      expect(isAllowedRequest(method, '/api/programs/' + path)).toBe(false);
    }
  });
});
