type NewSheet = Record<'district' | 'targetName' | 'callStatus' | 'callResult' | 'phone' | 'sexCode' | 'preferredPlace' |
  'foundDate' | 'manpikConfirmedAt' | 'manpikInfo' | 'notes' | 'introducerName' | 'ageText' | 'residence' | 'consultTopic', string>;

// 복제 폼에 원본 행 속성이 추가돼도 신청·배정·통화 이력 식별자는 저장하지 않는다.
export function newSheetPayload(value: NewSheet, notion: boolean) {
  const { district, callStatus, callResult, phone, sexCode, preferredPlace, foundDate, manpikConfirmedAt, manpikInfo, notes } = value;
  const [regionCode, districtCode] = district.split('\u001f');
  return {
    targetName: value.targetName.trim(), regionCode: regionCode || null, districtCode: districtCode || null,
    ...(notion ? { sexCode, preferredPlace, ...(callResult ? { callResult } : {}) } : { callStatus }),
    introducerName: value.introducerName.trim(), foundDate: foundDate || null, consultTopic: value.consultTopic.trim(),
    ageText: value.ageText.trim(), residence: value.residence.trim(),
    manpikConfirmedAt: manpikConfirmedAt ? manpikConfirmedAt + 'T00:00:00' : null, manpikInfo, notes,
    ...(phone.trim() ? { phone: phone.trim() } : {}),
  };
}
