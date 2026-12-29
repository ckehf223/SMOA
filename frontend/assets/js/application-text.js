// 목록/상세의 임의 속성은 내보내지 않는다. 전화번호는 열람 권한을 확인한 호출부가 한 건씩 제공한다.
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const kst = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export function applicationText(row, phone) {
    const lines = ['[여백 신청서]'];
    const add = (label, value) => {
        const answer = text(value);
        if (answer) lines.push(label + '  ' + answer);
    };
    const submitted = row.submittedAt && new Date(row.submittedAt);
    if (submitted && Number.isFinite(submitted.getTime())) add('접수일시', kst.format(submitted));
    add('이름', row.name);
    add('연락처', text(phone) || '등록된 번호 없음');
    add('성별', ({ M: '남', F: '여', MALE: '남', FEMALE: '여' })[row.gender] || row.gender);
    add('나이', row.age);
    add('거주지', row.residence);
    add('배정 구역', row.districtName);
    add('추천인', row.referral);
    add('선호 장소', row.location);
    add('공부·종사 분야', row.field);
    add('직종', row.occupation);
    add('필요한 디렉팅', row.directing);
    if (Array.isArray(row.plans?.selected)) add('1–2년 이내 계획', row.plans.selected.map(text).filter(Boolean).join(', '));
    add('기타 계획', row.plans?.other);
    add('가능 일정', row.availability);
    add('비고', row.notes);
    return lines.join('\n');
}
