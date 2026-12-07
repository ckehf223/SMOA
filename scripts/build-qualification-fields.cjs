'use strict';
// One-time preparation of transparent, editable heuristics. No AI/API calls at runtime.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const catalogue=require('../data/qualification/field-schedule-catalogue-20261207.json');
const descriptions={
 '인문':'일반 주간 학부 수업을 가정하면 저녁 시간 확보 가능성이 있습니다.',
 '사회 및 상경':'일반 주간 학부 수업을 가정하면 저녁 후보입니다. 실습·제작·수업 형태에 따라 달라질 수 있습니다.',
 '컴퓨터 및 정보':'일반 주간 학부 수업을 전제로 저녁 확보 가능성을 넓게 봅니다. 개발 직장인·대학원·연구실 상주처럼 명시된 추가 활동은 별도로 반영합니다.',
 '수학 및 자연과학':'일반 주간 학부 수업을 전제로 저녁 확보 가능성을 봅니다. 연구실 상주나 대학원 활동이 명시되면 변동 위험 규칙을 함께 적용합니다.',
 '공학':'일반 주간 학부생의 저녁 확보 가능성을 봅니다. 전공명만으로 설계·실험 상주를 단정하지 않으며 명시된 추가 활동은 함께 반영합니다.',
 '미술 및 디자인':'일반 주간 학부생의 저녁 확보 가능성을 봅니다. 고정 공연·촬영·야간 작업처럼 명시된 활동은 별도 규칙을 함께 반영합니다.',
 '교육':'일반 주간 학부 수업을 전제로 저녁 확보 가능성을 봅니다. 고정 실습·근무가 함께 적히면 그 활동도 반영합니다.',
 '관광 및 생활서비스':'전공명만으로 현직 서비스업 근무를 가정하지 않고 일반 주간 학부생의 저녁 확보 가능성을 봅니다.',
 '스포츠 일반':'비선수 일반 학부생의 저녁 확보 가능성을 봅니다. 운동선수·합숙·선수부 활동이 명시되면 별도 제외 또는 변동 위험을 반영합니다.',
 '공연 관련 추가 확인':'공연·촬영·리허설의 변동과 마감 때문에 정기 주 3회 확보가 어려울 가능성이 있습니다.',
 '보건계열 추가 확인':'학과·학년에 따른 임상 및 현장 실습 차이가 있어 검토합니다.',
 '학적 및 학습형태':'휴학·졸업 등 학적만으로 직장·수업·연구 활동을 알 수 없어 검토합니다.',
 '주간 고정 사무':'일반적인 주간 사무 근무를 가정하면 저녁 확보 가능성이 있습니다. 야근 여부를 확인한 결과는 아닙니다.',
 '주간 고정 기획':'일반적인 주간 기획·홍보·마케팅 근무를 가정하면 저녁 확보 가능성이 있습니다. 고정 야근·교대·당직이 함께 적히면 별도 위험 규칙을 적용합니다.',
 '주간 고정 정보기술':'개발·배포·장애 대응·프로젝트 마감의 변동 가능성이 있어 자동 통과에서 제외하고 검토합니다. 모든 IT 종사자가 야근한다는 뜻은 아닙니다.',
 '디자인 및 제작':'일반적인 주간 디자인·제작 근무를 가정하면 저녁 확보 가능성이 있습니다. 고정 야간 제작·당직이 명시되면 위험 규칙을 함께 적용합니다.',
 '교육 주간 고정':'일반적인 주간 수업 직무를 가정하면 저녁 확보 가능성이 있습니다. 야간 지도·당직·고정 야근이 명시되면 위험 규칙을 함께 적용합니다.',
 '교육 오후 및 저녁':'오후·저녁 수업 중심 근무를 가정하면 오전 확보 가능성이 있습니다. 개인 근무표 확인 결과는 아닙니다.',
 '시설 및 주간 고정':'주간 고정 근무라는 표현을 전제로 저녁 확보 가능성이 있습니다. 교대·잔업이면 다른 규칙을 적용합니다.',
 '교대 및 긴급 대응':'순환 교대·당직·긴급 대응은 월수금 고정 시간 확보가 어려울 가능성이 있습니다.',
 '고정 야간':'야간 근무의 출퇴근과 휴식 시간이 달라 오전·저녁 가능성을 단정하기 어렵습니다.',
 '판매 및 매장':'개점·마감·순환 근무와 예약에 따라 시간 확보 가능성이 달라집니다.',
 '영업 및 외근':'고객 상담·출장·현장 종료·긴급 출동의 변동 가능성이 있습니다.',
 '운송 및 일정 변동':'배차·운항·배송·외박 일정의 변동으로 고정 시간 확보가 어려울 가능성이 있습니다.',
 '의료 관련 추가 확인':'임상 의료·행정·고정 근무·교대 근무가 섞여 직무별 검토가 필요합니다.',
 '공연 제작 및 체육지도':'레슨·공연·촬영·대회 일정이 달라 고정 시간 확보 가능성이 불명확합니다.',
 '자율근무 및 상태':'자율·재택·프리랜서라는 명칭만으로 고객 대응·출근 의무·준비 활동 시간을 추정하기 어렵습니다.'
};
const profiles=[];
for(const [kind,rows]of [['STUDENT',catalogue.majors],['WORKER',catalogue.jobs]])for(const row of rows){
 const aliases=[row.name],base=row.name.replace(/(?:학과|전공|학부)$/,'').trim();
 if(base.length>=2)aliases.push(base);
 if(row.name.endsWith('학과')){const word=row.name.slice(0,-1);if(word.length>=2)aliases.push(word);}
 if(row.name.endsWith('과')&&row.name.length>3)aliases.push(row.name.slice(0,-1));
 const colloquial={
  '경영학과':['경영과','경영'], '경제학과':['경제과','경제'], '회계학과':['회계과'], '세무학과':['세무과'],
  '기계공학과':['기계과'], '전기공학과':['전기과'], '전자공학과':['전자과','전자전기공학과'],
  '컴퓨터공학과':['컴퓨터과','컴공과','컴공'], '소프트웨어학과':['소프트웨어과','소웨'],
  '정보통신공학과':['정보통신과','정통과'], '미디어커뮤니케이션학과':['미디어학과','미컴과'],
  '국어국문학과':['국문과'], '영어영문학과':['영문과'], '사회복지학과':['사회복지과','사복과'],
  '심리학과':['심리과'], '교육학과':['교육과'], '의학과':['의과대학','의학대학'],
  '간호학과':['간호과','간호대','간호대학'], '호텔경영학과':['호텔경영과'], '미용학과':['미용과'],
  '시각디자인학과':['시각디자인과','시디과'], '체육학과':['체육과']
 };
 aliases.push(...(colloquial[row.name]||[]));
 let tendency=row.grade==='사용자 제외'?'EXCLUDE':row.grade==='확보 어려움'?'DIFFICULT':'REVIEW';
 if(['인문','사회 및 상경','컴퓨터 및 정보','수학 및 자연과학','공학','미술 및 디자인','교육','관광 및 생활서비스','스포츠 일반',
  '주간 고정 사무','주간 고정 기획','디자인 및 제작','교육 주간 고정','시설 및 주간 고정'].includes(row.group))tendency='EVENING';
 if(row.group==='교육 오후 및 저녁')tendency='MORNING';
 if(['주간 고정 정보기술','교대 및 긴급 대응','운송 및 일정 변동'].includes(row.group))tendency='DIFFICULT';
 const reason=descriptions[row.group]||(row.group.startsWith('사용자 제외')?'사용자가 지정한 제외 범주에 해당합니다. 권한자는 사유를 남겨 예외 배정할 수 있습니다.':'학과·직무명만으로 시간 확보를 추정하기 어려워 검토합니다.');
 profiles.push({id:'field-'+crypto.createHash('sha256').update(kind+':'+row.name).digest('hex').slice(0,16),kind,label:row.name,
  aliases:[...new Set(aliases)],tendency,priority:10,reason,sourceUrls:row.source[1]?[row.source[1]]:[]});
}
function add(id,kind,label,aliases,tendency,priority,reason,sourceUrls=[]){profiles.push({id:'field-'+id,kind,label,aliases,tendency,priority,reason,sourceUrls});}
add('graduate','ANY','대학원·연구실 활동',['대학원','석사','박사','석박사','연구실상주','연구조교','RA'], 'DIFFICULT',300,
 '연구·실험·조교 활동과 지도 체계에 따라 시간이 달라 정기 주 3회 확보가 어려울 가능성이 있습니다. 대학원생 전체를 비합으로 단정하지 않고 검토합니다.',
 ['https://rule.cju.ac.kr/lmxsrv/law/lawFullContent.srv?SEQ=249&SEQ_HISTORY=1922']);
add('developer','ANY','개발·IT 직무',['개발자','앱개발','어플개발','애플리케이션개발','프론트엔드','백엔드','풀스택','프로그래머','IT종사자','IT업계','IT직군','IT','전산직','시스템엔지니어','데브옵스','DevOps','SRE'], 'DIFFICULT',200,
 descriptions['주간 고정 정보기술']);
add('work-pattern-risk','ANY','교대·당직·온콜·고정 야간활동',['교대근무','교대직','3교대','2교대','상시야근','잦은야근','고정야근','야근많음','당직','온콜','on-call','연구실상주','선수부','합숙훈련','야간제작','야간지도'],'DIFFICULT',250,descriptions['교대 및 긴급 대응']);
add('office','WORKER','일반 사무·행정',['사무직','사무원','사무보조','일반사무','행정직','행정사무','회사원','총무','경리','인사담당'],'EVENING',10,descriptions['주간 고정 사무']);
add('academy','WORKER','오후·저녁 학원 수업 직무',['학원강사','입시강사','보습강사','어학강사','학원데스크'],'MORNING',0,descriptions['교육 오후 및 저녁'],
 ['https://m.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet&wantedAuthNo=K140112612030008']);
add('computing','STUDENT','컴퓨터·정보 학부 계열',['컴공','컴공과','컴퓨터과','컴퓨터공학','소프트웨어','소웨','정보보안','인공지능','AI학과','AI전공'],'EVENING',0,descriptions['컴퓨터 및 정보'],
 ['https://cs.sunmoon.ac.kr/cs/cm/cntnts/cntntsView.do?cntntsId=239020&mi=40276']);
add('free-status','ANY','휴학·구직·무직 상태',['휴학생','휴학중','무직','구직중','구직자','취업준비생','취업준비중','취준생','취준'],'FLEXIBLE',20,
 '현재 정규 수업·직장 근무가 명시되지 않은 상태라 오전 또는 저녁 확보 가능성을 높게 봅니다. 실제 개인 일정의 확인 결과는 아닙니다.');
add('ordinary-college','STUDENT','일반 주간 학부 계열',['문과','이과','인문계열','상경계열','사회과학계열','자연과학계열','공대','공과대학','공학계열','사범대','사범대학','미대','미술대학'],'EVENING',0,
 '일반 주간 학부 과정의 저녁 확보 가능성을 넓게 봅니다. 의예·의료·악기·선수 등 명시된 제외 전공이나 추가 직무는 별도로 반영합니다.');
add('parttime','ANY','파트타임·알바',['아르바이트','알바','파트타임','파트타이머','시간제근무','시간제직원','주말전담'],'FLEXIBLE',20,
 '시간제·파트 근무라는 표현에서 오전 또는 저녁 시간 조정 가능성을 넓게 봅니다. 실제 근무표를 확인한 결과는 아니며 함께 적힌 다른 현재 직무·교대 위험도 반영합니다.');
add('cafe-parttime','ANY','카페·커피 매장 파트타임',['카페알바','카페아르바이트','커피알바','커피전문점알바','메가커피알바','메가mgc커피알바','메가엠지씨커피알바','컴포즈알바','컴포즈커피알바','스타벅스알바','이디야알바','빽다방알바','투썸알바','메가커피파트타임'],'FLEXIBLE',40,
 '커피 매장의 파트 근무는 오픈·미들·마감 등으로 나뉠 수 있어 오전 또는 저녁 조정 가능성을 봅니다. 특정 매장이나 개인의 근무시간을 확정한 결과는 아닙니다.',
 ['https://m.albamon.com/jobs/brand/normal/1060006']);
add('beauty-service','ANY','미용·헤어·뷰티 서비스 직무',['미용디자이너','헤어디자이너','미용실디자이너','헤어스타일리스트','미용사','미용실직원','뷰티디자이너','네일디자이너','네일아티스트','피부관리사'],'REVIEW',40,
 '매장 영업·예약·마감에 따라 오전과 저녁이 함께 겹칠 수 있어 검토합니다. 미용 전공 학생과 현직 디자이너를 구분하며 모든 근무자가 불가능하다는 뜻은 아닙니다.',
 ['https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet&wantedAuthNo=K131132611110039']);
add('design-general','WORKER','일반 디자인 사무 직무',['디자이너','디자인직','디자인사무'],'EVENING',0,descriptions['디자인 및 제작']);
add('music-unspecified','STUDENT','세부 전공 미상의 음악계열',['음대','음악대학','음악과'],'DIFFICULT',0,
 '세부 전공과 실기·공연 활동을 알 수 없는 음악계열은 시간 변동 가능성으로 검토합니다. 악기·기악·작곡·연기·무용이 명시되면 지정 제외를 적용합니다.');
const data={version:'field-schedule-20261207-v3',asOf:'2026-12-07',basis:'자유답변의 현재 학과·직종에 대한 넓은 운영용 추정 규칙. 학교명·희망/과거 직무를 분리하고 복수 현재 분야를 함께 반영함. 개인 일정·성향이나 실측 확률이 아니며 실제 요일별 참여 응답은 사용하지 않음.',
 tendencies:{MORNING:'오전 가능성',EVENING:'저녁 가능성',FLEXIBLE:'오전·저녁 조정 가능성',DIFFICULT:'고정 시간 확보 어려움 가능성 · 검토',REVIEW:'정보 부족·변동 가능성 · 검토',EXCLUDE:'사용자 지정 제외'},profiles};
const target=path.join(root,'backend/src/main/resources/data/qualification-fields-20261207.json');fs.writeFileSync(target,JSON.stringify(data,null,2)+'\n');
console.log(JSON.stringify({profiles:profiles.length,tendencies:Object.fromEntries(Object.entries(Object.groupBy(profiles,p=>p.tendency)).map(([k,v])=>[k,v.length]))}));
