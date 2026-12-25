import { describe, it, expect } from 'vitest';
import { duplicateValues } from '@legacy/calling-row-menu.js';
import { newSheetPayload } from '../../src/pages/calling/sheet/newSheet';
import { isAllowedRequest } from '../../src/api/readonly';

const source = {
  id:'9', rowVersion:2, applicationId:'12', targetId:'14', assignedUserId:'16', rounds:[{ code:'1' }],
  roundResults:{ '1':{} }, attemptCount:1, targetName:' 가상대상 ', phone:'***-****-0000', phoneLast4:'0000',
  introducerName:'가상인도자', callStatus:'DONE', callResult:'부재', ageText:'24', residence:'가상동',
  regionCode:'R1', districtCode:'D1', consultTopic:'진로', sexCode:'여', preferredPlace:'가상역',
  manpikConfirmedAt:'2026-12-22', manpikInfo:'', notes:'가상메모', foundDate:'2026-12-21',
};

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
