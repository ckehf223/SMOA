'use strict';
// One-time preparation of transparent, editable heuristics. No AI/API calls at runtime.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const catalogue=require('../data/qualification/field-schedule-catalogue-20261207.json');
const descriptions={
 '인문':'일반 주간 학부 수업을 가정하면 저녁 시간 확보 가능성이 있습니다.',
 '사회 및 상경':'일반 주간 학부 수업을 가정하면 저녁 후보입니다. 실습·제작·수업 형태에 따라 달라질 수 있습니다.',
 '컴퓨터 및 정보':'프로젝트·캡스톤·팀 작업에 따른 시간 변동 가능성이 있어 보수적으로 검토합니다. 개발 직장인과 학부생은 별도 규칙입니다.',
 '수학 및 자연과학':'실험·연구실·세미나의 운영 형태가 달라 학과명만으로 고정 시간 확보를 추정하기 어렵습니다.',
 '공학':'설계·실험·캡스톤·현장실습의 마감과 공동 작업으로 일정 변동 가능성이 있습니다.',
 '미술 및 디자인':'실기·전시·촬영·공동 작업과 마감 때문에 고정 시간 확보 가능성이 불명확합니다.',
 '교육':'일반 주간 학부 수업이면 저녁 후보이지만 교육·보육 실습과 방과후 활동 여부가 달라 검토합니다.',
 '관광 및 생활서비스':'현장·매장 실습과 서비스 근무 시간에 따라 오전·저녁 가능성이 달라집니다.',
 '스포츠 일반':'선수 여부·훈련·지도 활동이 달라 전공명만으로 고정 시간을 추정하기 어렵습니다.',
 '공연 관련 추가 확인':'공연·촬영·리허설의 변동과 마감 때문에 정기 주 3회 확보가 어려울 가능성이 있습니다.',
 '보건계열 추가 확인':'학과·학년에 따른 임상 및 현장 실습 차이가 있어 검토합니다.',
 '학적 및 학습형태':'휴학·졸업 등 학적만으로 직장·수업·연구 활동을 알 수 없어 검토합니다.',
 '주간 고정 사무':'일반적인 주간 사무 근무를 가정하면 저녁 확보 가능성이 있습니다. 야근 여부를 확인한 결과는 아닙니다.',
 '주간 고정 기획':'행사·캠페인·마감과 고객 대응에 따라 퇴근 시간이 달라질 수 있어 검토합니다.',
 '주간 고정 정보기술':'개발·배포·장애 대응·프로젝트 마감의 변동 가능성이 있어 자동 통과에서 제외하고 검토합니다. 모든 IT 종사자가 야근한다는 뜻은 아닙니다.',
 '디자인 및 제작':'수정 대응·제작 마감·촬영 등으로 고정 시간 확보 가능성이 불명확합니다.',
 '교육 주간 고정':'일반 주간 수업이면 저녁 후보이나 돌봄·보충수업·당직 등의 변동 가능성이 있어 검토합니다.',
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
 let tendency=row.grade==='사용자 제외'?'EXCLUDE':row.grade==='확보 어려움'?'DIFFICULT':'REVIEW';
 if(['인문','사회 및 상경','주간 고정 사무','시설 및 주간 고정'].includes(row.group))tendency='EVENING';
 if(row.group==='교육 오후 및 저녁')tendency='MORNING';
 if(['컴퓨터 및 정보','주간 고정 정보기술','교대 및 긴급 대응','운송 및 일정 변동'].includes(row.group))tendency='DIFFICULT';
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
add('work-pattern-risk','ANY','교대·당직·온콜·잦은 야근',['교대근무','교대직','3교대','2교대','상시야근','잦은야근','당직','온콜','on-call'],'DIFFICULT',250,descriptions['교대 및 긴급 대응']);
add('office','WORKER','일반 사무·행정',['사무직','사무원','일반사무','행정직','행정사무','회사원'],'EVENING',10,descriptions['주간 고정 사무']);
add('academy','WORKER','오후·저녁 학원 수업 직무',['학원강사','입시강사','보습강사','어학강사','학원데스크'],'MORNING',0,descriptions['교육 오후 및 저녁'],
 ['https://m.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet&wantedAuthNo=K140112612030008']);
add('computing','STUDENT','컴퓨터·정보 학부 계열',['컴공','컴퓨터공학','소프트웨어','정보보안','인공지능','AI학과'],'DIFFICULT',0,descriptions['컴퓨터 및 정보'],
 ['https://cs.sunmoon.ac.kr/cs/cm/cntnts/cntntsView.do?cntntsId=239020&mi=40276']);
add('free-status','ANY','휴학·구직·무직 상태',['휴학생','휴학중','무직','구직중','구직자','취업준비생','취준생'],'FLEXIBLE',20,
 '현재 정규 수업·직장 근무가 명시되지 않은 상태라 오전 또는 저녁 확보 가능성을 높게 봅니다. 실제 개인 일정의 확인 결과는 아닙니다.');
const data={version:'field-schedule-20261207-v2',asOf:'2026-12-07',basis:'학과·직종 명칭에 대한 운영용 추정 규칙. 개인 일정·성향이나 실측 확률이 아님. 실제 요일별 참여 응답을 판별에 사용하지 않음.',
 tendencies:{MORNING:'오전 가능성',EVENING:'저녁 가능성',FLEXIBLE:'오전·저녁 조정 가능성',DIFFICULT:'고정 시간 확보 어려움 가능성 · 검토',REVIEW:'정보 부족·변동 가능성 · 검토',EXCLUDE:'사용자 지정 제외'},profiles};
const target=path.join(root,'backend/src/main/resources/data/qualification-fields-20261207.json');fs.writeFileSync(target,JSON.stringify(data,null,2)+'\n');
console.log(JSON.stringify({profiles:profiles.length,tendencies:Object.fromEntries(Object.entries(Object.groupBy(profiles,p=>p.tendency)).map(([k,v])=>[k,v.length]))}));
