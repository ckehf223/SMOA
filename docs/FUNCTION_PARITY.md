# SMOA 기능 동등성(parity) 표 — 데스크톱 4.0.41 기준

## 콜링 · 삼동이 만픽 양식 전달 — 2026-12-21

- 콜링 배분의 만픽 추출에서 대상자별 **만픽 양식 보내기**를 제공한다. 배분 내역, 현재 입력 중인 차수와 콜링시트 만픽 추출 결과도 지원한다. 복사와 파일 내려받기는 그대로 사용할 수 있다.
- 현재 차수의 만남 일시, 구역, 인도자와 명부에서 유일하게 확인되는 구역장을 채운다. 분류는 노방을 기본으로 소셜링을 선택할 수 있다. 전송 화면에서 보완한 내용은 콜링 기록에 저장하지 않는다. 선택한 자료와 마지막 통화 버전, 메뉴별 권한·구역을 다시 확인한다.
- **삼동이로 보내기 → 텔레그램에서 시작 → 그룹 만들기** 순서다. 5분짜리 일회용 링크에는 임의 코드만 들어간다. 첫 사용자가 개인 대화에서 양식을 받고 그룹 생성·권한을 확인하면 기존 삼동이가 사진, 제목, 만픽 체크리스트와 알림을 설정한다. 기존 그룹을 덮어쓰지 않는다. 다른 사람에게 링크를 전달하지 않는다.
- 사후 자동 발송과 독립적으로 동작한다. 같은 서버의 삼동이 내부 주소만 사용한다. 운영 키는 /etc/smoa-samdong 아래 각 서비스 전용 파일로 관리하며 두 서비스가 동일한 전용 키를 읽어야 한다. Telegram 봇 토큰과 개인 계정 로그인 정보는 공유하지 않는다.

## 관리설정 → 텔레그램 연동 · 활동자 종합 발송 — 2026-12-21

- 총관리자 전용 메뉴에서 계정과 대화방을 관리한다. 그룹 연결을 해제하면 해당 그룹 예약만 중지하고 개인 연동과 개인 발송은 유지한다. 텔레그램에서 봇을 내보낸 뒤에도 웹에서 그룹 연결을 해제할 수 있다.
- 총관리자가 SMOA 알림봇을 한 번 등록한다. 일회용 링크에서 시작을 누르면 텔레그램 ID를 연결하고, 연결된 사용자가 지정한 그룹 또는 봇과의 개인 대화에 매일 지정 시각(한국 시간, 기본 23:29)에 발송할 수 있다. 개인 로그인·대화 목록 조회 기능은 제거했다.
- 계정 변경·연동 해제·봇 등록 해제·발송 중지·미리보기·복사를 지원한다. 모의 봇 응답과 가상 데이터로 연동과 발송 통제를 검사했다. 실제 봇 생성과 대화방 선택은 소유자가 직접 진행한다.
- 참여 인원은 당일 제출자 중복을 제거한다. 주관자 1~3타임 순서, 활동 시간, 두 역할의 본인 찾기, 활동자 문항별 평균과 작성자별 랜덤 사후를 표시한다. 랜덤 사후는 제목 다음 줄부터 한 사람당 한 줄씩 빈 줄 없이 표시하며 최대 인원을 조절할 수 있다. 기본 5명, 0은 제외다.
- 테스트는 날짜와 수신처를 지정하여 확인한 미리보기와 같은 내용을 즉시 한 번 전달한다. 사후가 없거나 미리보기 이후 내용이 바뀌면 전송하지 않는다. 예약 및 당일 자동 발송 이력과 독립적이다. 실제 외부 전송 없이 모의 봇으로 확인한다.
- 당일 사후가 없으면 발송을 생략한다. 시간 변경 후 중복 방지, 빈 날 건너뛰기, 미리보기와 최대 인원 변경을 가상 데이터로 검사한다.
- 기존 자료실 설정과 암호화 저장소를 사용한다. 연결 절차와 서버 준비는 [운영 안내](AFTER_TELEGRAM.md)를 참고한다.

## 이전 날짜 배분 취소와 차수별 만픽 추출 — 2026-12-21

- 배분 내역에서 완료·미완료 배분을 기간별로 조회하고 선택한 차수의 배정과 통화·이관 결과를 확인 후 함께 삭제한다. 다른 차수와 시트 메모는 유지한다. 변경·취소된 과거 배정은 이력으로 남긴다.
- 담당자 목록과 결과 입력창, 팀장 배분 내역에서 결과와 관계없이 차수별로 만픽 양식을 복사하거나 텍스트로 저장한다. 개별 추출은 미입력 항목을 건너뛰고 콜링 일시는 제외한다.

## 콜링자가 입력한 결과 정정 — 2026-12-21

- 콜링자용 ‘콜링 배분’에서 선택한 콜링자의 배분을 차수별로 조회한다. 쓰기 권한이 있으면 허용된 구역 안에서 작성자와 관계없이 최신 결과를 한 건씩 수정·초기화한다. 현재 배정, 시트와 통화의 버전을 서버에서 대조한다. 배분 취소 권한은 팀장 메뉴에 유지한다.

## 기본 콜링자와 만픽 정보 추출 — 2026-12-21

- ‘콜링 배분’은 계정별 기본 명단을 저장하고, 오늘 유효한 배분 건수로 균등하게 배분한다. ‘콜링 배분 내역’ 탭에서 배분 변경·취소, 결과 입력·수정을 처리한다.
- 콜링시트의 결과 입력창과 배분 메뉴에서 통화별 만남 일자와 시간, 선호 장소, MBTI, 학교/직장정보를 저장한다. 만픽 텍스트의 일시에는 약속한 날짜와 시간만 표시하며 미입력 시 대시로 둔다. 내보내기 권한과 구역 범위에 맞춰 최신 만픽 대상자 정보를 복사하거나 텍스트로 내려받는다. 기존 설정과 시트 메타데이터를 사용한다.

## 콜링시트 특이사항 수정과 배분 내역 — 2026-12-21

- 노션형 시트와 콜링 배분하기에서 특이사항 재수정·비우기를 지원한다. 원본 비고는 보존한다. 계정 단위 담당 항목은 두 시트와 배분 화면에서 숨기고 차수별 콜링자는 유지한다.
- 배분 미리보기에 기존 통화의 차수별 특이사항을 표시한다. 배분 내역에서 일자·콜링자·상태·이름으로 조회하고 미완료 건을 변경·초기화한다. 차수별 변경 전 배정을 기존 시트의 메타데이터로 보존한다. 도입 전 교체·삭제된 배정은 복원하지 않는다.
- 로컬 메모리 JAR과 가상 자료로 특이사항 재편집, 거절 이력을 둔 부재 정정과 다음 차수 배분, 참여 명단을 비운 뒤 콜링자 변경·일괄 초기화, 재조회와 이전 통화 보존을 확인했다. Chrome 320·390·768·1366px에서 미리보기와 내역을 확인했다. 실기기 및 운영 계정 저장은 시험하지 않았다.

## 콜링 시트 행 높이 — 2026-12-20

- 일반·노션형 콜링 시트에서 촘촘 보기, 표준 보기, 여유 보기의 행 높이와 일반 시트 목록의 세로 여백을 줄였다. 표 크기는 기존처럼 별도로 선택한다. 일반 시트의 최신 결과와 이력 버튼은 나란히 표시하고 모바일 이력 버튼 높이는 44px로 유지한다. 노션형 표의 만픽 정보는 한 줄부터 내용에 맞게 늘어나며 상세 편집창은 기존 두 줄로 시작한다. 저장 형식은 그대로다.
- 로컬 메모리 JAR와 Chrome 가상 자료로 두 시트에서 화면 폭 320·390·768·1366px, 표 크기 2종, 화면 밀도 3종을 조합한 48가지 경우를 확인했다. 기본 표 크기에서 한 줄짜리 표준 행은 1366px 기준 일반 약 64→41px, 노션형 53→41px이고 390px 기준 일반 약 74→49px, 노션형 53→41px이다. 모바일 목록, 이력 열기·닫기, 긴 메모 스크롤, 만픽 여러 줄 입력·축소를 확인했다. 실기기와 운영 계정 편집은 시험하지 않았다.

## 콜링 시트 특이사항과 결과 보고 복사 — 2026-12-19

- 일반·노션형 시트에서 특이사항의 줄바꿈을 공백 두 칸으로 표시하고 저장한다. 이전 기록에 메모를 추가할 때도 같은 간격을 쓴다. 기존 원문을 일괄 변경하지 않고 검색·상세 필터·시트 엑셀에 반영한다. 노션형 표의 긴 특이사항은 세 줄까지만 펼치고 나머지는 셀 안에서 스크롤한다. 만픽 정보와 개별 통화 기록은 기존 형식을 유지한다.
- 콜링 관리의 ‘결과 보고 복사’ 창에서 일일 결과, 주간 결과, 기존 조회 기간을 선택할 수 있다. 기준일과 그날을 포함한 토~금 주간을 각각 집계한다. 기간 외 조회 조건과 권한 범위를 유지하며 전체 페이지에서 만픽을 연결로 센다. 일일 보고만 연결 건별 콜링자/인도자/대상자를 표시한다. 기본 여섯 차수 외 회차는 기록이 있을 때 추가한다.
- 서버 및 JavaScript 테스트와 로컬 메모리 JAR의 Chrome 가상 자료로 확인했다. 320·390·768·1366px에서 일일 57건 중 1건과 주간 84건 중 2건의 미리보기·복사 전달값을 대조했다. 늦은 날짜 조회 응답, 일반 시트 입력, 노션형 시트의 모바일·PC 메모 추가와 긴 메모 높이도 확인했다. 실기기 및 운영 계정 저장은 시험하지 않았다.

## 모바일 목록과 조회 조건 — 2026-12-18

- 표 제목과 건수에 필요한 너비를 확보하고, 자리가 모자라면 행 수 선택과 등록 버튼을 다음 줄에 배치한다. 신청서·대상자·활동·사후·콜링 등 목록의 기본 열 폭은 이름, 메모, 관리 버튼에 맞춰 넓혔다. 가로로 긴 표는 표 안에서 이동하며 사용자가 지정한 열 너비와 순서는 유지한다.
- 통계 진단 구역 선택, 분석과 일보 조회 기간, 조직과 계정 검색, 개인 이름 선택 및 사후 보고 탭의 좁은 폭 배치를 조정했다. 콜링 배분 목록의 회차와 상태는 모바일에서 내용에 맞게 표시한다.
- `test/mobile-layout.browser.cjs`로 신청서 제목·날짜, 관리 버튼과 탭을 8개 너비에서 검사한다. 로컬 Chrome에서 33개 메뉴를 320·360·375·390·430·600·768·844·1024·1366px로 확인하고 로그인·펼친 메뉴·하위 탭·팝업을 포함해 519개 조건을 점검했다. 별도로 성장 분석, 콜링 배분과 권한 저장을 확인했다. 로컬 메모리와 가상 응답을 사용했다. 실기기와 운영 계정의 저장은 시험하지 않았다.

## 신청서 재배정과 콜링·권한 관리 화면 — 2026-12-18

- 웹 신청서의 신규 등록과 업무배정을 총관리자로 제한했다. 직접 접수·홈페이지 접수의 기존 업무 자료를 복구하고 누락된 한쪽을 추가한다. 기존 검토 및 재상신 절차는 유지한다. 세부 조건은 [신청서 관리](APPLICATION_MANAGEMENT.md)에 기록했다.
- 콜링 배분하기에서 열 너비를 CSS 속성으로 설정해 보안 정책을 유지한다. 기본 건수 조회의 불필요한 조인과 초기 설정 중복 요청을 제거했다. 콜링 배분의 모바일 날짜 선택, 닫기, 선택 막대를 조정했다. 권한 패키지 수정 저장 시 그리드를 유지한다.
- 서버 1,027개와 JavaScript 254개 테스트를 통과했다. Chrome 가상 자료에서 배분 버튼 조작과 48개 권한 중 2페이지 저장을 320·390·768·1366px에서 확인했다. 로컬 메모리 33개 메뉴를 열고 연결되지 않는 메뉴는 별도 가상 응답으로 점검했다. 실제 기기와 운영 계정의 저장·복구는 시험하지 않았다.

## 성장 분석 시각화·검색 조건·실행 제안 — 2026-12-17

- 성장 분석의 구역별 화면은 구역, 개인별 화면은 구역과 개인, 반별 화면은 반만 선택한다. 일반 실적 화면의 나이·분류·직업·기타 조건은 성장 분석에 전달하지 않는다. 기준일은 오늘로 시작하며 7일 단위로 이동할 수 있다. 단계 전주·전월 비교와 기존 상세표를 유지한다.
- 종합 분석에 6개 시점의 꺾은선, 지표별 색상표, 참여 구성 및 전환 막대, 요일별 참여·활동시간·사후보고·찾기 비교, 대상별·장소별 막대를 추가했다. 각 점은 해당 시점에 끝나는 7일이다. 측정값이 없는 구간은 선을 잇지 않는다. 색상표 강도는 행마다 독립적으로 계산한다. 대상별 비교 막대는 두 기간 중 큰 값 순으로 최대 5개를 표시한다.
- 기준과 비교 기간에 모두 활동 상태가 기록된 사람만 참여 유지·시작·중단·비활동 유지 집계에 포함한다. 권한과 소속 범위는 기존 분석과 같다. 요일별 활동시간은 사람별 겹친 시간을 제외하고 시작일에 귀속한다. 콜링 기록은 계속 제외한다.
- 구역은 참여 공백과 복귀 일정, 반은 반복 참여와 시간 편중·주관 분산, 개인은 반복 요일과 쉬었던 날을 중심으로 기록의 의미와 다음 행동을 제안한다. 선택 기간 비교와 별도로 기준·1주 전·2주 전이 모두 기록된 경우에만 연속 증감을 판단한다. 데이터가 부족하면 기록 확인을 우선한다. 실행안은 우선순위에 따라 최대 3개를 보여주고 7일 뒤 확인할 지표를 제안한다. 실제 일정이나 목표를 자동 저장하지 않는다.
- 가상 Chrome 320·390·1440px에서 세 화면의 검색 조건, 비교 지표·기간·날짜 이동, 개인 목록 제한, 실행안 바로가기와 표 전환을 확인했다. 실제 기기·운영 로그인은 검증하지 않았다. 로컬 증빙은 test-output/growth/v2.json과 v2-build.log에 남겼다.

## 구역 보류 삭제와 신청서 전송, 종합 성장 분석 — 2026-12-17

- 전도일보 대상자 탭에서 해당 구역의 일보 쓰기 권한으로 직접 보류한 건을 삭제할 수 있다. 승인 대기는 제외한다. 삭제 확인 후 버전과 상태를 잠금 안에서 다시 검증한다. 삭제 이력과 원본 집계 제외를 유지하고 보류함의 복귀를 막는다.
- 신청서 신규 등록과 보낼 곳 선택은 신청서 메뉴 전용이다. 검토·배정의 기존 검토 기능은 유지한다. 전송 범위와 동의 처리 기준은 docs/APPLICATION_MANAGEMENT.md에 정리했다.
- 성장 분석의 기본 종합 화면은 기준일 포함 7일과 1주·2주·1개월·2개월·3개월 전 각 7일을 비교한다. 단계 전주·전월 달력 비교도 유지한다. 선택한 구역·반·개인의 상태 기록, 겹친 구간을 합친 순활동 시간, 주관·참여 사후보고와 개인 찾기, 9단계 도달을 비교한다. 분류2와 나이 필터는 단계와 찾기 분포에 적용한다.
- 찾은 날을 기준으로 장소·요일·1시간대·조합별 건수와 증감을 제공한다. 구역에는 장소 수와 장소·요일·시간대별로 증감이 가장 큰 항목, 반에는 같은 조합에서 찾기를 기록한 인도자 수와 동행 후보, 개인에게는 여섯 기간 중 반복된 조합과 다음 활동 제안을 표시한다. 장소·시간 미입력은 별도 표시하고 일정 제안에 쓰지 않는다. 명부 연결 인도자는 각 조합에서 한 번만 센다. 보류·삭제 키는 중복을 제거한 목록을 먼저 만들어 조회한다.
- 구역은 기록 인원 대비 참여율과 적극 활동, 반은 반복 참여와 시간 편중·주관 분담, 개인은 참여일과 적극 활동·단계별 성과에 중점을 둔다. 값이 없는 기간이나 분모가 0인 비율은 비교하지 않는다. 증감과 항목별 조건으로 강점, 점검 사항과 다음 행동을 제안한다.
- 성장 분석은 콜링 기록을 조회하거나 계산에 사용하지 않는다. 만픽 단계는 기존 전도 대상자의 단계 도달일을 사용한다. 사후보고는 수치만 집계한다.
- 서버 1,011개와 Node 239개 검사를 통과했다. 운영 DB는 읽기 전용 SELECT로 구문과 가상 자료를 대조했다. 가상 Chrome 320·390·1440px에서 보류 삭제·취소와 신청서 메뉴 제한, 종합 분석의 기간·대상·찾기 조건 전환을 확인했다. 세 전송 경로는 서비스 대역으로 검증했다. 실제 기기와 운영 업무 등록·삭제는 확인하지 않았다. 로컬 증빙은 test-output/growth/에 있다.

## 구역별·개인별·반별 데이터의 성장 분석 — 2026-12-16

- 기존 실적·효율 화면과 별도로 세 메뉴에 성장 분석 탭을 추가했다. 각 메뉴의 조회 권한, 구역 범위와 반별 보고 권한을 두 기간에 똑같이 적용한다. 반별 데이터는 기존처럼 허용된 구역의 같은 반을 합산하며 등록된 1~3반의 숫자·코드·명칭을 구분 없이 집계한다.
- 기준일은 한국 날짜로 오늘까지 선택한다. 전주는 자료실의 주 시작일부터 기준일까지와 7일 전의 같은 요일을, 전월은 각 달의 1일부터 같은 일자까지를 비교한다. 전월이 짧으면 두 기간 모두 전월 말일의 일자까지 표시한다.
- 찾B부터 센터등록까지 9개 단계의 도달일별 건수를 비교한다. 한 기간에만 기록된 항목도 포함하고 양쪽 모두 해당 단계 0건이면 유지와 구별한다. 이전 값이 0일 때 증감률은 계산하지 않는다. 도넛과 비교표는 한 기간 이상에서 단계 실적이 있는 항목을 대상으로 한다.
- 단계와 개별 항목을 선택해 증감, 우선 점검할 단계와 다음 목표 제안을 확인한다. 감소 시 이전 실적 회복, 합계가 유지·증가한 때에는 최대 감소 항목 한 곳의 회복을 가정한 합계, 그 외에는 1건 추가를 제안한다. 조회 전용이며 저장된 목표나 업무 자료를 변경하지 않는다.
- GrowthTest, ClassReportServiceTest, ClassReportSqlTest 및 growth-analysis.test.js로 기간 경계와 권한, 두 기간의 연결 및 증감 계산을 점검했다. 가상 자료로 PC와 모바일 폭에서 화면 전환, 조회·필터, 그래프 선택, 비교표 페이지 이동과 개별 분석을 확인했다.

## 대시보드 일별 찾기 표시점 수치 — 2026-12-16

- 일별 찾기 흐름의 조회 기간과 비교 기간 표시점에 건수 숫자만 표시한다. 두 값이 가까운 날짜는 위아래로 나누고 선과 같은 색을 사용한다. 0건도 표시하며 미집계 값은 비워 둔다.
- 일별 수치 펼치기와 연결된 상세 표를 제거한다. 날짜 점의 구역별 이동과 날짜 슬라이더는 유지한다. 날짜가 많아 숫자가 겹칠 때는 그래프 영역만 가로로 이동하며 슬라이더로 선택한 날짜도 보이는 영역으로 이동한다.

## 콜링시트(노션) 속성 옵션과 자동 차수 — 2026-12-16

- 성별·선호 장소·컨설팅 주제를 노션형 검색 옵션으로 선택한다. 원본 노션 공개 화면의 옵션 정의 2개·79개·4개와 순서·태그 색상을 반영한다. 공백만 다른 남성 옵션은 통합하며 기존 미등록 값은 유지한다. 선택·해제는 자동저장하고 신규 등록에서도 같은 옵션을 쓴다.
- 노션 메뉴의 차수는 1~5차 중 마지막 배정으로 자동 계산한다. 기존 수동값과 관계없이 목록·단건·저장 응답·필터·정렬·집계·엑셀에서 같은 값을 사용한다. 노션 신규·수정·일괄·자동저장 API는 직접 차수 입력을 거절한다.
- 원본 노션은 읽기 전용으로 확인했다. 서버 옵션 스냅샷과 기존 미등록 값 보존 및 자동 차수의 회귀 검증은 `CallingSheetNotionEditTest`, `CallingSheetRoundPreviewTest`, `CallingSheetNotionDbEditServiceTest`, `CallingSheetSqlContractTest` 및 웹 셀 편집 검사에 포함한다.

## 표 제목·표시 행수와 메뉴 굵기 — 2026-12-16

- 공통 표의 제목·건수와 표시 행수를 같은 줄에 배치한다. 서버에서 페이지를 나누는 목록과 대상자의 이력 조회도 같은 제목 행을 사용한다. 긴 제목은 제목 영역 안에서 줄바꿈하고 선택칸을 오른쪽에 유지한다.
- 콜링 관리 결과 보고의 차수별 연결 결과와 만픽 정보 제목 행을 맞추고, 제목·표시 행수와 표 사이에 10px 간격을 둔다. 표시 행수 설정과 페이지 이동은 유지한다.
- 상위 메뉴는 굵기 700, 하위 메뉴와 중간 소분류는 500을 사용한다. 현재 선택한 메뉴는 700으로 강조한다. PC·모바일과 양쪽 테마에서 같은 구분을 사용한다.

## 콜링시트(노션) 자동저장 — 2026-12-16

- 웹의 노션형 표와 목록에서 담당·선택값·회차 결과를 즉시 저장한다. 일반 글자는 입력을 멈춘 뒤 약 1초 또는 칸을 벗어날 때, 시트의 특이사항은 작성을 마친 뒤 한 번만 전송한다. 데스크톱과 기존 콜링시트의 명시적 저장은 유지한다.
- 노션 메뉴의 단건 조회와 자동저장 API는 조회·쓰기 범위 및 회차 기록에 필요한 콜링 관리 권한을 검사한다. 시트 버전, 회차 이력과 통화 ID·버전을 확인하고 같은 트랜잭션에서 결과와 요청 처리 정보를 보관한다. 행별 최근 24건은 동일 요청의 재전송을 인식한다. 이전 버전의 요청은 재적용하지 않는다.
- 검증에는 `CallingSheetNotionEditTest`, `CallingSheetRoundPreviewTest`, `calling-notion-autosave.test.js`, `calling-notion-editors.test.js`, `calling-sheet-attempts.test.js`를 사용한다. 가상 API로 PC 1280×720과 모바일 390×844에서 저장·충돌 비교·팝업을 확인했다.
- 가상 2,698행·회차 배정 6,251건과 논리 CPU 2개, 최대 힙 384 MiB의 로컬 메모리 서버에서 편집자 5명·10명·20명이 각각 분당 6건씩 1분간 저장했다. 210건 모두 성공했고 각 구간의 저장 p95는 27.25, 26.92, 20.81ms였다. 별도 동시 수정 시험에서 같은 회차 20건 중 1건을 반영하고 19건을 거절했다. 동일 요청 5건은 통화 1건을 만들었다. 운영 MariaDB의 지연과 물리 단말기 동작은 측정하지 않았다.

## 웹 홈 이동과 한글 가독성 — 2026-12-16

- 사이드바 상단의 SMOA 로고와 이름은 홈 링크다. 대시보드가 허용되면 해당 화면을 열고, 없으면 로그인 때와 같은 첫 허용 메뉴를 연다. 메뉴 닫기·접기는 별도 버튼이다. 브라우저 뒤로가기를 지원한다.
- 로그인·비밀번호·업무 화면의 공통 글꼴은 [Pretendard](https://github.com/orioncactus/pretendard) 1.3.9의 Medium과 Bold 웹용 서브셋을 사용한다. 글꼴과 라이선스를 함께 제공하고 버전이 붙은 두 글꼴 파일만 장기 캐시한다. 메뉴는 PC 13.5~14px, 모바일 14~15px이며 상위·하위 메뉴의 굵기로 계층을 구분한다.
- `program-context.test.js`에서 권한별 홈과 버튼 분리를, `FontResourceTest`에서 글꼴 응답과 캐시 적용 범위를 검사한다.

## 콜링시트(노션) 셀 편집 — 2026-12-16

- 찾기일·이력은 조회만 가능하며 특이사항은 기존 문구를 유지하고 새 메모만 덧붙인다. 차수는 담당 배정에 따라 자동 표시하며 나머지 값은 표와 목록, 모든 속성에서 수정한다. 만픽 정보는 줄바꿈과 전체 내용 미리보기를 지원한다.
- 수정한 인적 정보와 구역은 시트에만 저장한다. 신청서와 대상자 원본 및 권한 판정용 구역을 보존한다. 연락처는 시트별로 암호화하고, 명시적으로 비운 값에는 원본을 다시 채우지 않는다. 회차별 결과 입력은 기존 콜링 관리와 연동한다.
- 검증 범위는 `CallingSheetNotionEditTest`, `CallingSheetNotionDbEditServiceTest`, `SheetLocalEditsTest`, `CallingSheetSqlContractTest`, `calling-notion-editors.test.js` 등이다.

## 콜링시트(노션) 메뉴와 권한 분리 — 2026-12-15

- 콜링시트(노션)를 서버에 독립 프로그램으로 등록한다. 메뉴 관리와 권한 패키지에서 사용 여부, 순서, 접근·조회·쓰기·내보내기를 따로 설정한다. 기존 콜링시트를 비활성화해도 노션 화면을 사용할 수 있다.
- 기존 시트와 같은 자료·이력·콜링 관리 기록을 사용한다. 공용 보기와 결과 옵션을 그대로 유지하며 최초 등록 때만 기존 패키지 권한을 이어받는다. 외부 노션 자료를 가져오지 않는다.
- 검증 범위는 `CallingSheetNotionAccessTest`, `CallingSheetRoundPreviewTest`, `CallingNotionPreferencesApiTest`, `ProgramAdminApiTest`와 화면의 메뉴·권한 패키지 테스트다. 메뉴별 페이지/API 차단, 구역별 동작 권한, 결과 저장과 콜링 관리 연동을 가상 자료로 점검한다.

## 전도일보 지역 보고 텍스트와 시간 숫자 — 2026-12-15

- 전도일보의 일보·주간 보고에 지역 전체 텍스트 조회와 복사를 제공한다. 일일 보고는 활동자 수, 선택일 신규 합B와 대상자 이름, 토~금 주간 찾B/만픽/찾A/합B, 지역장과 구역별 활동자 명단을 포함한다. 지역·날짜는 구역 편집 조건과 별도로 선택한다.
- 주간 텍스트는 상태 1~4별 명단, 양방향 활동 전환과 전주 대비 증감을 표시한다. 한 구성원은 기간 중 가장 낮은 상태 번호로 한 번 집계하고 상태 1~3을 활동자로 센다. 확정일은 저장된 활동 명단을 사용하며 양 주에 기록된 사람만 전환으로 집계한다. 미기록은 별도 안내한다. 지역장·구역·직책·이름 순서와 기존 3지역장 활동 1 규칙을 따른다.
- 텍스트 API는 전도일보 READ의 전체 지역 범위를 확인한다. 단계 실적은 구역별 보고와 같은 관리 대상자 날짜 및 보류·삭제·검토/취소 제외 기준을 재사용한다. 클립보드 접근이 제한되면 본문을 선택하고 수동 복사 방법을 안내한다.
- 누적 Excel의 찾기시간은 시 숫자로 기록한다. 13:41은 숫자 13, 자정은 숫자 0으로 쓰며 빈칸·기존 수기값·수식과 열 서식을 보존한다.

## 구역별 보고의 대상자 기준 집계 — 2026-12-14

- 실적과 복음방 보유는 대상자 관리의 대상자·관리 상태를 기준으로 계산한다. 신규 찾B 보류 원본, 삭제 대상자, 검토 중·취소 신청은 제외한다. 보류 후 다시 등록한 대상자는 새 대상자의 찾은 날짜로 집계하며 원본의 실적 제외 상태를 유지한다.
- 단계별 신규 실적은 현재 대상자의 단계별 날짜를 사용한다. 찾A 날짜 열이 있는 경우 날짜를 비우면 원시 변경 이력에서 실적을 복구하지 않는다. 탈락일은 삭제 상태와 구분하며 이미 도달한 단계 실적을 없애지 않는다.
- 복음방 보유는 현재 복음방 단계의 대상자를 인도자 구역으로 집계한다. 탈락일은 제한하지 않으며 찾은 날짜가 조회일 뒤인 대상자는 제외한다. 과거 조회도 저장된 구역별 합계 대신 대상자에서 재계산하고 해당 구역의 결과가 없으면 0을 표시한다.

## 구역별 보고의 토~금 주간 — 2026-12-14

- 하단 이미지는 찾B·만픽, 찾A·합B, 일일·주간 찾B 순서로 배치하고 마지막 이미지도 카드 영역을 채운다.
- 조회일이 속한 토요일~금요일을 개강·전도 현황과 각 주간 목표·누적 집계 범위로 사용한다. 일일 결과와 보유 기준일은 조회일이며, 이미지와 표에 실제 주간 범위를 함께 표시한다.

## 엑셀 구역별 보고 이미지 — 2026-12-14

- 첨부 사진에 있는 일일 신규·개강 현황·전도 현황·찾B와 만픽·일일과 주간 찾B·찾A와 합B 여섯 보고표를 순서대로 이미지로 표시한다. 병합 머리글, 모든 구역 수치, 목표·달성률, 총합과 실제 조회 기간을 SVG로 그리고 선택하면 확대한다.
- 하단 표는 높이 제한을 제거하고 열 너비와 줄바꿈을 조정해 내부 스크롤을 줄인다. 주간·월간 범위는 웹의 실제 집계 기간을 이미지 하단에 표시한다.

## 구역별 보고 카드와 일일 합B — 2026-12-14

- 구역별 일일 결과에서 찾B·찾A·합B를 구역별 수치와 합계로 표시한다. 합B는 선택한 기준일의 도달 실적을 사용한다.
- 보고 카드에서 구역별 실적·목표·달성률을 읽고, 하단 **표로 보기**를 펼치면 여섯 표를 확인할 수 있다. 넓은 화면은 한 줄에 최대 세 표, 좁은 화면은 두 표 또는 한 표를 나란히 표시한다.

## 찾기효율분석과 구역별 보고 — 2026-12-14

- **데이터현황 → 찾기효율분석**과 개인별·반별 데이터의 **찾기 상세**는 장소·시간대, 장소별, 시간대별로 같은 표를 제공한다. 조회 기간에 찾은 대상을 처음 찾은 장소와 시간에 연결해 찾B 건수, 조회 종료일까지 찾A·합B 도달 건수와 찾B 대비 비율을 보여 준다. 장소·시간 미입력도 집계하고, 엑셀에는 세 기준의 수치와 도달률을 포함한다.
- 누적 양식의 구역별 보고에 해당하는 일일·주간·월간 실적, 보유현황, 두 단계 조합의 목표 보고를 카드 격자로 배치한다. 실적과 목표·달성률은 한 셀에서 확인하고, 작은 화면은 한 열에서 표와 구역명을 읽을 수 있다. 왼쪽 메뉴의 조회 범위 표기를 제거했다.

## 전도일보 과거 작성 제한 — 2026-12-14

- 구역별 최신 확정일과 지역의 최신 최종 확정일 가운데 더 최근 날짜를 기준으로, 그보다 앞선 전도일보를 조회 전용으로 연다. 기준일 당일의 기존 권한과 확정 규칙을 적용한다. 지역 최종 확정 및 취소에도 소속 구역의 최신 확정일을 적용한다. 기존 확정본·요약을 조회할 수 있고, 누적 엑셀은 기존의 내보내기 권한과 최종 확정 조건을 따른다.

## 모바일 콜링 작업 목록과 직접 저장 — 2026-12-13

- 모바일 콜링시트의 펼쳐진 카드 폼을 짧은 대상자 목록으로 바꾼다. 이름·구역·인도자·담당·최근 결과를 보여주고, 대상자를 열면 전화·차수 선택·담당 배정·결과 입력을 바로 사용할 수 있다. 만픽·특이사항과 대상자 정보는 펼쳐서 확인한다. 이전·다음 대상자와 목록 복귀는 같은 미저장 초안을 유지한다.
- 모바일 결과 입력의 `결과 저장`은 해당 대상자의 담당·결과를 서버에 함께 저장한 뒤 닫는다. 실패 시 입력과 요청 ID를 보존한다. 개인 창의 저장은 현재 대상자만 반영하며 다른 대상자의 미저장 내용은 남긴다. 미저장 행과 하단 저장 영역에 상태를 표시하고 목록·개인 창에서 초안 요약을 공유한다.
- POST 저장 후 최신 목록 조회가 실패하면 저장 완료를 안내하고 오래된 행 편집을 잠근다. 새 조회에 성공한 뒤 기록을 이어가며, 저장을 다시 생성하지 않는다. 화면 폭을 바꾸거나 목록·전체 표를 전환해도 초안과 행 고정을 보존한다. 기존 PC 표의 결과 입력 적용·일괄 저장은 유지한다.
- 검증: Node 121개 통과. 가상 자료로 저장 지연·실패·같은 요청 재시도, 저장 후 조회 실패, 담당과 결과 동시 저장, 대상자 사이의 미저장 격리, 긴 이름을 확인했다. 320/390/768/1440px에서 목록·전체 표 8조합의 가로 넘침·화면 오류가 없고 320px 대상자 이름 열 고정도 확인했다. 증빙은 `test-output/calling-mobile-redesign-20261213/`에 보관한다. 운영 자료 쓰기와 DDL은 없다.

## 복수 권한 패키지·모바일 콜링·전도일보 운영 점검 — 2026-12-13

- 사용자 관리에서 계정의 권한 패키지를 여러 개 선택한다. 활성 패키지의 화면별 조회·저장·내보내기 권한을 합치고 각 동작을 허용한 구역 범위를 별도로 유지한다. 전체 조회가 다른 패키지의 구역 제한 저장·내보내기 범위를 확대하지 않는다. 기존 단일 패키지 계정, 마지막 총관리자·패키지 삭제·세션 재계산 보호를 유지한다. 저장은 기존 SYSCFG를 사용하며 DDL은 없다.
- 모바일 콜링시트는 요약 카드를 기본으로 표시하고 전체 표·작게 보기로 전환한다. 상세 조회조건은 접어서 시작하며, 편집 중인 값은 표시 전환과 저장 실패 때 보존한다. 전체 표에는 고정할 마지막 열과 현재 상태를 표시한다. 고정 열이 좁은 화면 전체를 덮지 않도록 가용 폭을 확인하며, 공통 표의 모바일 행 수 선택·페이지 버튼을 44px로 보완한다.
- 전도일보 활동 저장 중 일자·구역·탭·확정 조작을 잠가 응답이 다른 조회조건 아래 표시되는 문제를 막는다. 공통 편집창도 저장 중 입력을 잠그고 실패하면 복구한다. 신규 대상자 폼은 같은 요청 식별자를 유지하여 서버 저장 뒤 응답이 끊긴 재시도가 같은 초안을 반환하게 한다. 변경된 내용이나 이미 반영·취소된 요청의 재사용은 충돌로 안내한다. 기존 SYSCFG 요청 영수증에는 구역·일자·초안 ID·해시만 기록하며 신규 테이블은 만들지 않는다.
- 검증: Java 778개·Node 107개 통과. 32개 운영 메뉴의 가상 화면을 320/390/1440px에서 96회 확인했다. 콜링 카드·표 전환과 고정 열, 모바일 복수패키지 저장·재열기, 지연·실패한 활동 저장, 응답 유실 후 동일 폼 재시도를 확인했다. 최종 메모리 실행 API에서 중복 대상자 0건, 구역 확정·취소와 지역 최종 확정·취소를 확인했다. SQL 전용 조회는 가상 응답으로 화면을 점검하며 실제 운영 입력을 시험하지 않는다. 증빙은 `test-output/mobile-permissions-launch-20261213/`에 보관한다. 실제 휴대폰 기기 동작은 별도 사용 확인 대상이다.

## 신규 신청의 추천인 기준 배정·합자 참고 판별 — 2026-12-13

- 새 신청은 합자 판별 O/X/확인 필요 및 판별 활성 여부와 관계없이, 신청일 명부에서 배정 가능한 추천인이 한 명으로 확인되면 해당 구역·인도자에 배정하고 찾B 일보를 한 번 기록한다. 미매칭·동명이인·배정 불가능 명부와 확정된 일보의 신청은 검토 대상으로 보관한다.
- 합자 판별 결과와 근거는 확인용으로 저장한다. 자동 배정은 판별 결과를 O로 덮어쓰지 않으며, 기존 신청의 배정·보류·취소·재상신 및 명시적인 수동 검토는 유지한다. 과거 미배정 자료는 일괄 변경하지 않는다.
- 검증: 접수·판별 서비스의 가상 자료 검사, 기존 동의·암호화·중복 접수·확정 일보 회귀 검사, 1440/390/320px에서 설정·배정 완료·검토 대기 9개 조합을 확인한다. 증빙은 `test-output/qualification-advisory-20261213/`에 보관한다.

## 자료작업 화면과 두 엑셀 다운로드 — 2026-12-02

- 데스크톱 4.0.42를 기준으로 자료작업의 엑셀 가져오기 카드, 일보 모드·설정·입력 순서, 정리본 가져오기 창, 활동 기록과 활동·찾기 분석 화면 및 PC 화면의 패널과 필드 스타일을 대조한다. 모바일에서는 카드와 입력 칸을 세로로 놓는다.
- **일보·누적 엑셀 저장**은 하나의 요청에서 같은 보고일의 누적 XLSX와 일보 정리본 XLSX를 생성한다. 원문과 정리본 업로드 모두 새 누적본 생성 및 업로드한 기존 누적본 반영을 지원한다. 브라우저에서 자동 다운로드와 파일별 다운로드를 제공한다.
- 데스크톱 양식 4종과 웹에서 가져올 수 있는 정리본·활동시간 양식을 제공한다. 웹 보고서는 조직 범위와 내보내기 권한을 사용한다. 데스크톱의 자료실 잠금·교체 및 암호화 .cddshare 기능은 PC 자료실 기능이다. 기존 보고 원문에서만 알 수 있는 보고일별 유지 횟수는 웹 분석에서 집계하지 않는다.

## 일보 가져오기·변환과 누적 엑셀 — 2026-12-02

- 웹의 **일보 변환 · 분석**에서 전체·구역별 원문과 단계별 슬래시 입력 순서를 사용한다. 활동자 순서와 제외·이름 통합, 보고일의 구역 명부, 기존 대상자 정보를 변환에 반영한다. 정리본에는 활동자·찾기·업데이트·활동자보고 네 시트를 저장한다.
- 변환 미리보기 또는 정리본 XLSX 가져오기에서 새 누적 엑셀을 다운로드한다. 기존 누적 파일을 선택하면 활동수·찾기DB·교사DB에 반영한 사본을 받는다. 정리본을 열 때 파일의 보고일과 포함된 시트를 확인하며, 자료 반영은 별도 미리보기와 저장 단계를 거친다.
- 4.0.42와 웹은 일반 탈락의 날짜와 사유를 함께 쓴다. 같은 일자의 빈 사유는 다시 반영해 채우고, 기존 사유가 다르면 확인할 행으로 남긴다. 찾기DB에서 교사DB로 상신한 기록과 실제 탈락을 구분한다.
- 가상 자료로 원문·정리본·기존 누적 파일 다운로드, 웹에서 만든 파일의 데스크톱 반영 및 재독을 확인했다. 증빙은 인접 Three Area의 `test-output/web-daily-20261202/`와 `test-output/release-4.0.42/`에 있다.

## 콜링시트·모바일·확정 일보 — 2026-11-30

- SMOA 콜링시트는 노션에서 사용하던 차수별 담당, 결과, 만픽 정보 및 업무 메모를 표·모바일 카드로 편집한다. 담당 선택은 조직 명부 ID와 CA01 차수 코드를 사용한다. 신청 원문의 비고와 콜링 업무 특이사항은 별도로 보존한다.
- 공통 표는 헤더의 보이는 열 구분선에서 마우스·터치 너비 조절을 받는다. 권한 패키지 목록은 데스크톱에서 300px이며 모바일에서 편집 영역과 수직으로 배치한다. 개인·반의 장소별 시간대 현황은 가용 공간에 맞춰 두세 열에 표시한다.
- 전도일보는 구역과 날짜별 편집 초안을 별도로 보존하고 관리자 확정 때 대상자 변경을 반영한다. 누적 엑셀에는 확정본을 사용한다. 신카접수와 센터등록은 대상자 관리에서 입력한다.

검증 자료는 인접 Three Area의 `test-output/web-calling-mobile-daily-20261130/`와 `test-output/mobile-grid-followup-20261130/`에 있다.

작성: 2026-11-26. 기준은 **데스크톱 4.0.41 전체**(`src/ui/app.js` 22개 메뉴, `src/preload.cjs` 허용 IPC action 전체, 메뉴 내 data-action). 기존 웹(Node) 138개 경로는 `docs/legacy-route-inventory.json` 이다. 이 문서는 **완료 주장이 아니라 행별 현황**이다.

상태 값: **구현** = Java 로 이식되어 local-memory 에서 실제 동작하고 테스트로 검증됨 / **부분** = 일부 규칙만 이식 / **미이식** = Java 업무 규칙 없음(화면은 “데이터 연결 준비 중”, API 501) / **적응** = 데스크톱 전용 기능을 웹 방식으로 바꿔야 하며 미구현 / **제외·충돌** = 지침 충돌 또는 별도 작업 범위.

## 웹 업무 개선 25항목 — 2026-11-29

- 로그인과 업무 셸을 루트 주소에서 보여준다. 메뉴와 화면 간 링크는 브라우저 기록으로 이동하며 페이지와 API는 서버가 해당 프로그램과 동작 권한을 검사한다. 메뉴 검색은 사이드바에 있고 상세 팝업은 화면 가운데에 열린다.
- 현황은 지난주와 전체 분류를 지원한다. 인도자와 교사 반의 숫자 이관값은 004-standardize-report-class.sql로 PS02 코드에 맞춘다. 직업 미입력은 과거 코드 0과 명부 미연결을 포함한다. 구역 노방 요일별 효율과 개인·반의 장소·시간대·요일 창출 점수를 제공하며 8주 외부 구역 비교는 집계만 허용한다.
- 콜링 만픽 명단, 차수·나이·요일·시간 분석, 콜링시트의 명시적 저장과 연락처 조회를 제공한다. 대상자 관리와 전도일보는 같은 대상자 편집을 사용한다. 활동 기록은 시간 구간을 직접 등록·수정하고 일보·주간보고·누적 엑셀은 관리자 권한을 확인한다.
- 사후 분석은 수치·체크리스트와 메모 키워드 집계를 함께 보여준다. 구역·반 기간 목표는 분리된 표에서 확인하고 입력한 값을 권한 내 전체 범위에 복사할 수 있다. 조직 기준일의 소속과 사용 기간을 보존하며 공통코드와 메뉴 트리에서 등록·수정할 수 있다.
- 2026-12-14 사후 공통 조회 기간: 활동자·주관자·사후 분석에서 날짜 입력, 어제/오늘/금주/금월, 주 이동, 초기화 및 조건 복원 후 달력의 시작일 상한·종료일 하한을 함께 갱신한다. 어제 조건 재진입 후 오늘 조회가 막히던 오류를 수정했다. 가상 브라우저의 기존 코드 재현, 세 화면의 오늘 조회, 390px 달력 직접 선택, 연도 경계 직접 입력과 역순 기간 차단을 확인했다. 증빙: `test-output/after-today-20261214/result.md`.
- 2026-12-14 사후 활동자 응답 분포: 분석 요약/체크리스트 분석의 막대를 운영 CSP에서도 표시하고, 아니다·때때로·그렇다 색상 범례 및 문항별 응답 건수/비율/총수를 함께 제공한다. 실제 문항 응답 수 기준 소수 첫째 자리 반올림이며 기존 비율 표와 일치한다. 무응답 안내·0%/100%·접근성 라벨·다크 테마 및 320/390/1440px 배치를 가상 검증했다. 증빙: `test-output/after-distribution-20261214/result.md`.
- 2026-12-14 전도일보: 대상자 되돌리기 버튼을 제거하고 최초 편집 전 업무 값 대비 '변경됨'만 표시한다. 확정/취소 뒤에도 기준 지문을 유지하고, 원본으로 되돌리면 표시를 해제하되 현재 실자료에 적용할 초안은 별도로 유지한다. 확정 당시 비교 지문은 다른 날짜 수정과 반복 확정 요청으로 변하지 않는다. 기존 원본이 없는 배포 전 확정·취소 건은 현재 실자료를 기준으로 보강한다. 구성원 활동 저장은 전체 명부를 대상으로 초안/기존값/기본 미활동4 순서로 기록하고 전체 저장 인원을 표시한다. 가상 상태전이·권한·날짜·JSON호환 검사와 390px 저장/실패·재시도/배지 표시 증빙: `test-output/daily-baseline-20261214/result.md`.

검증 기록은 인접 Three Area의 test-output/web-business-updates-20261129/ 및 업무별 증빙에 있다.

## 표에서 한 열씩 너비 조절 — 2026-11-29

기본 표는 화면의 가용 폭을 채운다. 헤더 경계를 끌어 열을 늘리면 같은 만큼 표 전체 폭이 늘고 다른 열의 폭은 유지된다. 화면보다 넓어진 부분은 표 안에서 가로로 스크롤한다. 두 줄 헤더의 상위 제목을 조절하면 그 그룹에 속한 열에만 너비가 배분된다.

## 웹 표 전체 너비 복원 — 2026-11-29

헤더 글자 폭을 기준으로 열의 비율을 정하고, 표는 배정된 가로 공간을 채운다. 필요한 열 너비의 합이 큰 표는 내부에서 가로로 스크롤한다. 조절 핸들은 화면에 표시된 열 너비를 기준으로 작동하고, 드래그해 바꾼 열 너비·순서를 저장한다. 구역별 찾기 증감의 행 수 선택과 페이지 이동은 표와 함께 오른쪽 영역에 배치한다.

## 헤더에서 조작하는 웹 표 — 2026-11-29

모든 웹 표에서 헤더와 본문 값을 가운데에 맞추고, 초기 열 너비는 헤더 글자와 정렬 표시의 실측 폭으로 정한다. 헤더 경계선을 끌면 너비가 바뀌고 두 번 클릭하면 기본 너비로 돌아간다. 헤더를 끌면 열 제목과 값이 함께 이동한다. 정렬 가능한 헤더의 클릭 정렬, 하단 페이지 이동과 기존 보고서에 저장한 열 설정을 유지한다. 모바일에서도 헤더를 표시하며 표 안에서 가로로 스크롤한다.

두 줄 헤더는 같은 그룹 안의 개별 열 또는 상위 그룹을 이동할 수 있다. 구역별 일보·전일자 전도현황에서 병합 셀과 합계가 가리키는 열을 보존한다. 개인별 참여와 실적, 기록·콜링 목록, 권한 체크박스와 분석표의 Chrome 검증은 인접 Three Area의 `test-output/web-header-grid-20261129/`에 있다.

## 웹 표 하단 페이지 번호 — 2026-11-29

사용자가 요청한 웹 표시 방식에 맞춰 표시 행 수 선택기는 표 위에 두고, 여러 페이지가 있는 표에는 아래 가운데에 이전 화살표·페이지 번호·다음 화살표를 표시한다. 조회 결과가 한 페이지면 이동 버튼을 숨긴다. 공통 분석 표와 서버 조회 목록에서 같은 버튼을 사용하며, 번호를 선택하면 해당 페이지로 바로 이동한다. 표시 행 수를 바꾸면 첫 페이지로 돌아간다.

가상 자료 237행으로 공통 표·기록·콜링·사후 보고·여백·소셜링·단계 산정 내역을 검사했다. 1440·390·320px에서 배치, 정렬 후 합계, 여러 표의 독립 이동을 확인했다. 검증 기록은 인접 Three Area의 `test-output/web-table-numbers-20261129/checks.json`과 `test-output/web-table-pagination-20261129/external-pagers.json`에 있다.

## 4.0.41 화면별 디자인 대조 — 2026-11-29

열려 있던 데스크톱과 운영 Chrome에서 대시보드와 구역별 데이터를 대조했다. 가상 자료실의 원본 업무 메뉴 22개와 로그인 화면을 캡처하고, 웹 메뉴 32개를 데스크톱 및 모바일 폭에서 확인했다. 원본의 SVG 로고·선 아이콘과 Segoe UI·맑은 고딕 글꼴 순서를 사용한다. 웹의 제목 배너에는 업무 설명과 해당 계정이 사용할 수 있는 작업을 표시한다.

| 화면 | 반영한 구성 |
| --- | --- |
| 대시보드·구역별 데이터 | 단계별 실적, 조회 조건, 카드, 기간 증감과 구역별 표 |
| 개인별·반별·찾기 통계·단계 강약·진단 | 참여와 창출자 순위, 지표 강조색, 분석 탭과 상세 조건 |
| 대상자·활동·지역활동·단계 이동·목표 | 목록과 조건의 순서, 단계별 색상, 등록·엑셀 버튼 위치와 입력창 |
| 일보·콜링·소셜링 | 변환·등록·조회 도구, 회차별 카드와 빈 결과 표시 |
| 조직·공통코드·설정 | 조직 트리와 명부, 그룹 선택과 항목 표, 화면 색상과 밀도 설정 |
| 웹 전용 메뉴 | 사후·콜링시트·여백 신청서·시스템 관리의 제목과 작업 아이콘 |

기본 사용 메뉴 28개 중 소셜링 두 화면은 기존 데이터 연결 안내를 표시한다. 격리 환경에서만 비활성 메뉴 4개를 열어 확인했다. 변경 이력은 이 환경의 실제 API가 503을 반환해 정상 목록도 가상 응답으로 따로 검증했다. 화면 자료와 검증 기록은 데스크톱 작업 폴더의 `test-output/web-design-parity-20261129/`에 있다.

## 현재 웹 이식 상태 — 2026-11-27

Spring Boot는 기존 SMOA 웹 디자인의 로고, 테마, 표시 밀도, 관리 메뉴를 사용한다. 모바일에서 왼쪽 메뉴를 열고 닫을 수 있다. Chrome에서 가상 대상자 등록·목록 재조회와 콜링시트 메뉴를 확인했다. 실제 3지역 자료실은 SSH 터널로 연결한 local 프로파일에서 조회했다.

원본 화면과의 추가 대조를 통해 대시보드 주·월과 실적·활동 보기, 대상자와 활동 상세 팝업, 콜링 조회·입력·현황 배치, 구역·개인·반·단계 분석 표, 소셜링 모임별·월별 표를 정리했다. 권한 패키지는 왼쪽 목록과 오른쪽 편집으로 나누고 프로그램 선택 팝업 및 전체·지정 구역 선택을 사용한다. 콜링시트 화면은 이후 원본 자료를 받을 별도 메뉴로 유지한다.

| 메뉴 | 현재 연결 | 데스크톱 4.0.41 대비 남은 작업 |
|---|---|---|
| 대시보드 | 현재 대상자·탈락·단계별 인원, 기간·구역별 찾기·활동, 일별 추이 | 주·월 비교, 자료원 전환, 목표 카드, 상세 탐색 |
| 대상자, 활동, 단계 이동 | 실제 DB 목록·상세·기존 편집 경로, 대상자 XLSX, 50행 페이지와 SQL 전체 건수 | 데스크톱의 상세 보기와 정렬·엑셀 옵션 대조 |
| 변경 이력 | 사용자 요청으로 메뉴 비활성화. 기록 저장과 기존 이력은 보존 | — |
| 구역별 데이터 | 기간·구역·분류, 직전 기간, 활동자율, 찾기 연결, 시간대 집계·XLSX | 8주 단계 추이, 점유·전환 상세와 일계 보완 |
| 개인별·반별 데이터, 단계 강약 | 구역·기간·반·분류별 찾기·단계 날짜·활동 집계 및 XLSX, 기간 내 단계 간 건수 비율 | 전일자 현황, 상세 찾기·시간대, 코호트와 집단별 심화 비교 |
| 찾기·주관자 통계, 통계 진단 | 노방 찾기와 주관 시간 연결, 시간대·연결 사유, 기간별 품질·장소·도달률과 XLSX | 회차별 장소 점수, 대상자 구성, 소셜링 심화 진단 |
| 콜링 관리·현황 | 조회·권한 범위 편집·결과 보고, 회차와 미연결 기록, 표준/MIG XLSX 및 일보 미리보기·등록 | 기존 자료 전체에 대한 자동 대조 확대, 가져오기 용량 제한(1MB/2,000행) |
| 콜링시트 | 독립 메뉴, 구역 권한, 회차 담당자, 조회·편집·휴지통·엑셀 | 필요 시 노션 보기 조건의 추가 대조. 기존 노션 데이터는 이관하지 않음 |
| 조직, 공통코드, 목표, 지역활동 | 명부 조회·편집, 코드 조회, 목표·지역활동 조회와 개별 편집 | 조직 계층 편집, 공통코드 편집, 일괄 등록, 활동자 정렬·이름 통합 |
| 소셜링 관리·현황 | 모임·접수 조회, 월별 집계, XLSX | 모임·접수 저장과 대상자 전환, 전환 심화 분석 |
| 엑셀 · 자료 가져오기, 일보 변환 · 분석 | 사용자 요청으로 두 메뉴 비활성화. 콜링 관리의 엑셀·일보 기능은 사용 가능 | — |
| 설정 | 자료실과 주 시작 요일, 권한 범위 안에서 변경 | 사용자 정의 필드, 일보 열과 활동자 규칙 등 나머지 설정 |
| 사용자·권한·프로그램 | 계정당 단일 패키지, 메뉴·동작·구역 범위 관리 | 서버에 맞춘 데이터 관리·백업 UI와 데스크톱 설정 대조 |

실DB 대조 건수는 대상자 644명, 활동 2,253건, 콜링 712건, 변경 이력 10,547건, 구성원 119명, 목표 272건, 지역활동 1,947건이다. 소셜링은 모임 2개·접수 0건, 콜링시트는 0건이다. 새 콜링시트는 DB 백업 후 테이블 2개와 메뉴 1개를 추가했으며 기존 업무행 수와 FK 0을 확인했다. 실제 자료에 대한 검증은 목록·집계·내보내기 위주이며 생성·수정 검증은 가상 자료 또는 단위 테스트 범위다.

## 1. 2026-11-26 초기 이식 현황

- 메뉴/프로그램 25개: 미이식 18, 부분 4, 구현 3
- 데스크톱 IPC action 102개: 적응 12, 제외·충돌 16, 미이식 67, 구현 4, 부분 3
- 기존 웹 API 138개: 미이식 117, 구현 16, 부분 5

## 1.1 1단계(2026-11-26) 당시 영속 연결 현황

이 단계에서는 웹에서 MariaDB까지 계정·권한, 지역·구역, 대상자·활동·이력과 연결했다. 아래 표는 실제 DB 접속 검증 전의 초기 상태를 기록한다. 최신 결과는 상단의 현재 웹 이식 상태를 참고한다.

| 영역 | 상태 | 비고 |
|---|---|---|
| 계정·패키지·프로그램·구역 조회(USERMSTR/AUTHMSTR/AUTHDTL/AUTHORG/PGMMSTR/ORGMSTR/ORGDTL) | 코드·SQL 구현, DB 실행 검증 전 | DB 행잠금(총관리자 패키지 FOR UPDATE)으로 마지막 총관리자 보호 |
| 대상자(TGMSTR) 조회·등록·부분 수정·단계 이동·탈락/복귀·소프트 삭제·연락처(암호화) | 코드·SQL 구현, DB 실행 검증 전 | 원본 필드 전체, ROW_VERSION 409, LIB_ID·구역 복합키 범위 |
| 활동(ACTMSTR) 대상자 활동 + 독립 활동(TGT_ID NULL) | 코드·SQL 구현, DB 실행 검증 전 | 소프트 삭제·ROW_VERSION 은 001-web-persistence.sql 적용 필요 |
| 단계/상태/변경 이력(TGSTGLOG/TGSTATLOG/CHGLOG) | 코드·SQL 구현, DB 실행 검증 전 | 현재 행 + 이력 + CHGLOG 한 트랜잭션, CHGLOG 해시 체인 |
| 공통코드 조회(CODEDTL STAGE 등) | 읽기만 | 공통코드 **관리**(codes.*)는 미이식 |
| 지역활동·분석·소셜링·콜링·엑셀/일보 가져오기·목표·조직/설정 | **미이식 그대로 501** | 다음 단계에서 연속 이식 |

**따라서 업무 기능 이식은 완료되지 않았다.** 완료된 것은 인증·권한 패키지·프로그램/계정 관리와 records 모듈의 대상자·활동·변경 이력·단계 이동 집계·대상자 엑셀 내보내기뿐이다. 나머지는 아래 “미이식” 행이며 후속 구현 대상이다(우선순위는 5절).

## 2. 초기 메뉴(프로그램)별 현황

| 프로그램 ID | 메뉴 | 모듈 | 상태 | 원본 근거 | Java 처리 | 웹 화면 | 검증 증거 |
|---|---|---|---|---|---|---|---|
| dashboard | 대시보드 | analytics | 미이식 | dashboard.query, dashboard-drill, grid-reset, 기간 필터 | 없음(ModuleController 501) | pages/dashboard.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| findingStats | 찾기·주관자 통계 | analytics | 미이식 | finding.stats.export, finding-stats.cjs(834줄) | 없음(ModuleController 501) | pages/findingStats.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| regionData | 구역별 데이터 | analytics | 미이식 | regional-analytics.cjs, 월·지역 조회 | 없음(ModuleController 501) | pages/regionData.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| memberData | 개인별 데이터 | analytics | 미이식 | performance.cjs, member-performance-tab | 없음(ModuleController 501) | pages/memberData.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| classData | 반별 데이터 | analytics | 미이식 | performance.cjs | 없음(ModuleController 501) | pages/classData.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| diagnostics | 통계 진단 | analytics | 미이식 | diagnostics.query, diagnostics.cjs·diagnostic-*.cjs | 없음(ModuleController 501) | pages/diagnostics.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| stagePerformance | 단계 강약 분석 | analytics | 미이식 | stage-performance.query/details/export, full-time-performance.* | 없음(ModuleController 501) | pages/stagePerformance.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| socialingManage | 소셜링 관리 | socialing | 미이식 | socialing.query/program.save/intake.save/intake.delete/promote | 없음(ModuleController 501) | pages/socialingManage.html + assets/modules/socialing.js | 모듈 상태/501: ModuleApiTest |
| socialingStats | 소셜링 데이터현황 | analytics | 미이식 | socialing.cjs 집계 | 없음(ModuleController 501) | pages/socialingStats.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| callingManage | 콜링 관리 | calling | 미이식 | calling.query/people/save/delete/excel.*/report.* | 없음(ModuleController 501) | pages/callingManage.html + assets/modules/calling.js | 모듈 상태/501: ModuleApiTest |
| callingStats | 콜링 데이터 현황 | analytics | 미이식 | calling-report.cjs 집계 | 없음(ModuleController 501) | pages/callingStats.html + assets/modules/analytics.js | 모듈 상태/501: ModuleApiTest |
| people | 대상자 관리 | records | 부분(DB 영속 코드 완료·DB 실행 전) | person.save/delete/restore/lifecycle + 엑셀 내보내기 | records.RecordsService / RecordsController → RecordsMapper.xml(TGMSTR) | pages/people.html + assets/modules/records.js | ScopeAndRecordsTest, RecordsFullFieldApiTest, MyBatisRecordRepositoryTest, MapperSqlContractTest, ContactCryptoTest |
| activities | 활동 기록 | records | 부분(DB 영속 코드 완료·DB 실행 전) | activity.save/delete/delete.batch | records.RecordsService / RecordsController → RecordsMapper.xml(ACTMSTR) | pages/activities.html + assets/modules/records.js | ScopeAndRecordsTest, RecordsFullFieldApiTest |
| regionalActivity | 지역활동기록 | records | 미이식 | regional.activity.choose/import/save/remove/copy-report | 없음(ModuleController 501) | pages/regionalActivity.html + assets/modules/records.js | 모듈 상태/501: ModuleApiTest |
| stages | 단계 이동 분석 | records | 부분 | stage-cohort.cjs, 단계 이동 이력 집계 | records.RecordsService.stageSummary(TGSTGLOG, 기준 행 제외). 코호트 분석(stage-cohort)은 미이식 | pages/stages.html + assets/modules/records.js | ScopeAndRecordsTest |
| history | 변경 이력 | records | 부분(DB 영속 코드 완료·DB 실행 전) | history-mode, history-detail, restore | records.RecordsService.history(TGSTGLOG/TGSTATLOG/CHGLOG 병합). 변경 전·후 상세(BEFORE/AFTER_JSON) 표시·이력에서 복원은 미이식 | pages/history.html + assets/modules/records.js | ScopeAndRecordsTest, MyBatisRecordRepositoryTest |
| reports | 엑셀 · 자료 가져오기 | imports | 미이식 | excel.export/template/choose/import, import-preview.cjs | 없음(ModuleController 501) | pages/reports.html + assets/modules/imports.js | 모듈 상태/501: ModuleApiTest |
| daily | 일보 변환 · 분석 | imports | 미이식 | daily.*, daily.area.* | 없음(ModuleController 501) | pages/daily.html + assets/modules/imports.js | 모듈 상태/501: ModuleApiTest |
| goals | 구역·반 기간 목표 | goals | 미이식 | goal.save/list/batch/delete/export | 없음(ModuleController 501) | pages/goals.html + assets/modules/goals.js | 모듈 상태/501: ModuleApiTest |
| settings | 설정 | organization | 미이식 | settings.save | 없음(ModuleController 501) | pages/settings.html + assets/modules/organization.js | 모듈 상태/501: ModuleApiTest |
| organization | 조직 · 구성원 관리 | organization | 미이식 | organization.* | 없음(ModuleController 501) | pages/organization.html + assets/modules/organization.js | 모듈 상태/501: ModuleApiTest |
| codes | 공통코드 관리 | organization | 미이식 | codes.* | 없음(ModuleController 501) | pages/codes.html + assets/modules/organization.js | 모듈 상태/501: ModuleApiTest |
| users | 사용자 관리(신규 웹 관리) | identity | 구현 | 데스크톱의 잠금·비밀번호 대신 서버 계정 | account.AccountAdminService / web.AdminController | pages/users.html + assets/modules/identity.js | AccountAdminApiTest, LastSuperAdminTest |
| permissions | 권한 패키지 관리(신규 웹 관리) | identity | 구현 | 기존 role 기반 permissions 를 단일 패키지로 대체 | permission.PackageService / web.AdminController | pages/permissions.html + assets/modules/identity.js | PackageAdminApiTest, PackageChangePropagationTest |
| programs | 프로그램 관리(신규 웹 관리) | identity | 구현 | 신규 | program.ProgramService / web.AdminController | pages/programs.html + assets/modules/identity.js | ProgramAdminApiTest |

## 3. 데스크톱 IPC action 전체 (`src/preload.cjs`)

| action | 메뉴 | 상태 | 웹/Java 대응 | 비고 |
|---|---|---|---|---|
| status | 공통 | 적응 | /api/auth/me | 자료실 상태 → 서버 세션 상태 |
| create | 공통 | 제외·충돌 | - | 자료실 생성(금고 비밀번호) — 웹은 서버 계정·DB 로 대체 |
| unlock | 공통 | 적응 | POST /api/auth/login | formLogin + CSRF, 시도 제한 |
| lock | 공통 | 적응 | POST /api/auth/logout, 세션 유휴 만료 30m | Electron 잠금 → 세션 |
| touch | 공통 | 적응 | 세션 유휴 타임아웃 |  |
| state | 공통 | 적응 | 업무 API 별 조회 | 전체 상태 덤프 대신 프로그램별 API |
| query | 대시보드 | 미이식 | analytics 모듈 data API | src/dashboard.cjs |
| password.change | 공통 | 미이식 | (없음) 계정 본인 비밀번호 변경 API 미구현 | 총관리자 초기화만 있음 |
| backup.list | 공통 | 제외·충돌 | - | 자료실 백업 → 서버 DB 백업(운영 절차)로 대체 필요. 최신 요구와 AGENTS 충돌 항목 |
| backup.restore | 공통 | 제외·충돌 | - | 위와 동일 |
| workspace.create | 공통 | 제외·충돌 | - | 자료실 생성·전환·관리: AGENTS 는 웹 이관에서 제외, 최신 요구는 대응 설계. 충돌 보고 참조 |
| workspace.switch | 공통 | 제외·충돌 | - | 위와 동일 |
| workspace.rename | 공통 | 제외·충돌 | - | 위와 동일 |
| workspace.delete.preview | 공통 | 제외·충돌 | - | 위와 동일 |
| workspace.delete | 공통 | 제외·충돌 | - | 위와 동일 |
| share.export | 공통 | 제외·충돌 | - | .cddshare 공유: AGENTS 는 제외(권한 경계로 대체), 최신 요구는 암호화 업·다운로드 설계. 충돌 보고 참조 |
| share.choose | 공통 | 제외·충돌 | - | 위와 동일 |
| share.preview | 공통 | 제외·충돌 | - | 위와 동일 |
| share.import | 공통 | 제외·충돌 | - | 위와 동일 |
| settings.save | 설정 | 미이식 | organization 모듈 | src/main.cjs settings.save |
| migration.choose | 공통 | 제외·충돌 | - | 기존 자료 이관은 웹 기능 검증 후 별도 작업(AGENTS) |
| migration.preview | 공통 | 제외·충돌 | - | 위와 동일 |
| migration.import | 공통 | 제외·충돌 | - | 위와 동일 |
| migration.cancel | 공통 | 제외·충돌 | - | 위와 동일 |
| diagnostics.query | 통계 진단 | 미이식 | analytics |  |
| stage-performance.query | 단계 강약 분석 | 미이식 | analytics |  |
| stage-performance.details | 단계 강약 분석 | 미이식 | analytics |  |
| stage-performance.export | 단계 강약 분석 | 미이식 | analytics | stage-performance-workbook.cjs |
| full-time-performance.query | 단계 강약 분석 | 미이식 | analytics |  |
| full-time-performance.export | 단계 강약 분석 | 미이식 | analytics |  |
| performance.export | 개인/반별 데이터 | 미이식 | analytics |  |
| finding.stats.export | 찾기·주관자 통계 | 미이식 | analytics |  |
| socialing.query | 소셜링 관리 | 미이식 | socialing |  |
| socialing.program.save | 소셜링 관리 | 미이식 | socialing |  |
| socialing.intake.save | 소셜링 관리 | 미이식 | socialing |  |
| socialing.intake.delete | 소셜링 관리 | 미이식 | socialing |  |
| socialing.promote | 소셜링 관리 | 미이식 | socialing | 소셜링→대상자 전환 |
| calling.query | 콜링 관리 | 미이식 | calling | 회차·미연결·원문 결과 |
| calling.people | 콜링 관리 | 미이식 | calling |  |
| calling.save | 콜링 관리 | 미이식 | calling |  |
| calling.delete | 콜링 관리 | 미이식 | calling |  |
| calling.excel.template | 콜링 관리 | 미이식 | calling |  |
| calling.excel.export | 콜링 관리 | 미이식 | calling |  |
| calling.excel.preview | 콜링 관리 | 미이식 | calling | 미리보기 중복/오류 |
| calling.excel.apply | 콜링 관리 | 미이식 | calling | 미리보기 확정 |
| calling.report.preview | 콜링 관리 | 미이식 | calling |  |
| calling.report.export | 콜링 관리 | 미이식 | calling |  |
| calling.report.copy | 콜링 관리 | 적응 | calling(브라우저 클립보드) | 미이식 |
| codes.group.save | 공통코드 | 미이식 | organization |  |
| codes.item.save | 공통코드 | 미이식 | organization |  |
| codes.group.delete | 공통코드 | 미이식 | organization |  |
| codes.item.delete | 공통코드 | 미이식 | organization |  |
| codes.collect | 공통코드 | 미이식 | organization |  |
| codes.export | 공통코드 | 미이식 | organization |  |
| organization.node.save | 조직 | 미이식 | organization |  |
| organization.member.save | 조직 | 미이식 | organization |  |
| organization.node.delete | 조직 | 미이식 | organization |  |
| organization.member.delete | 조직 | 미이식 | organization |  |
| organization.class.batch | 조직 | 미이식 | organization |  |
| organization.export | 조직 | 미이식 | organization |  |
| organization.template | 조직 | 미이식 | organization |  |
| excel.simple.template | 조직/엑셀 | 미이식 | imports |  |
| person.save | 대상자 | 구현(영속 코드) | POST/PUT·PATCH /api/programs/people/items[/{id}], PUT .../{id}/phone | 원본 필드 전체 + 부분 수정(보낸 필드만, null=지움) + ROW_VERSION 409 + 연락처 AES-256-GCM. 검증: RecordsFullFieldApiTest. DB 실행 전 |
| person.delete | 대상자 | 구현 | DELETE /api/programs/people/items/{id} | 소프트 삭제 + 이력 |
| person.restore | 대상자/이력 | 구현 | POST .../items/{id}/undelete |  |
| person.lifecycle | 대상자 | 부분 | POST .../{id}/stage|dropout|return | 단계 이동·탈락·복귀 + TGSTGLOG/TGSTATLOG + CHGLOG 한 트랜잭션, 적용 시각(한국)·시각 미상 구현. 탈락일 정정·이력 수정은 미이식 |
| activity.save | 활동 | 부분(영속 코드) | POST/PUT·PATCH /api/programs/activities/items | 날짜·시작/종료·분·종류·활동자·반·장소·세션·메모, 대상자 활동/독립 활동. 원본 `a.id` 기반 고유 규칙·참여자 목록 등 세부 활동 유형은 미이식 |
| activity.delete | 활동 | 구현 | DELETE .../items/{id} |  |
| activity.delete.batch | 활동 | 미이식 | (없음) | 선택 일괄 삭제 |
| regional.activity.choose | 지역활동 | 적응 | 파일 업로드 필요 | 미이식 |
| regional.activity.import | 지역활동 | 미이식 | records |  |
| regional.activity.save | 지역활동 | 미이식 | records |  |
| regional.activity.remove | 지역활동 | 미이식 | records |  |
| regional.activity.copy-report | 지역활동 | 미이식 | records |  |
| goal.save | 목표 | 미이식 | goals |  |
| goal.list | 목표 | 미이식 | goals |  |
| goal.batch | 목표 | 미이식 | goals |  |
| goal.delete | 목표 | 미이식 | goals |  |
| goal.export | 목표 | 미이식 | goals |  |
| excel.export | 엑셀 | 부분 | GET /api/programs/people/export/items.xlsx | 대상자 목록 단일 시트만. 원본 통합 업무 엑셀은 미이식 |
| excel.template | 엑셀 | 미이식 | imports |  |
| excel.choose | 엑셀 | 적응 | 브라우저 파일 업로드(multipart) 필요 | 미이식. OS 경로를 서버로 받지 않음 |
| excel.import | 엑셀 | 미이식 | imports | 미리보기→확정, 재실행 중복 방지 |
| daily.example | 일보 | 미이식 | imports |  |
| daily.folder.choose | 일보 | 적응 | 업로드/다운로드로 대체 | OS 폴더 선택은 웹에 없음 |
| daily.folder.open | 일보 | 적응 | 다운로드로 대체 | open-folder 불가 |
| daily.preview | 일보 | 미이식 | imports | daily-parser.cjs |
| daily.export | 일보 | 미이식 | imports |  |
| daily.area.export | 일보 | 미이식 | imports | daily-area-workbook.cjs |
| daily.area.cumulative.choose | 일보 | 적응 | 업로드로 대체 |  |
| daily.area.import.choose | 일보 | 적응 | 업로드로 대체 |  |
| daily.area.import.preview | 일보 | 미이식 | imports |  |
| daily.area.import.details | 일보 | 미이식 | imports |  |
| daily.area.import.apply | 일보 | 미이식 | imports |  |
| daily.area.activity-order.get | 일보 | 미이식 | imports |  |
| daily.area.activity-order.save | 일보 | 미이식 | imports |  |
| daily.area.activity-roster.get | 일보 | 미이식 | imports |  |
| daily.area.activity-roster.save | 일보 | 미이식 | imports |  |
| daily.area.slash-layout.get | 일보 | 미이식 | imports |  |
| daily.area.slash-layout.save | 일보 | 미이식 | imports |  |
| daily.analytics | 일보 | 미이식 | imports |  |
| daily.report | 일보 | 미이식 | imports |  |

## 4. 메뉴 내 세부 UI 기능(`src/ui/app.js` data-action 등)

| 기능 | 원본 | 웹 상태 | 비고 |
|---|---|---|---|
| 메뉴 트리 편집(menu-add-view, 메뉴 순서·숨김) | menu-tree.js | 미이식 | 서버 프로그램 순서·활성으로 대체. 사용자별 메뉴 편집은 미이식 |
| 필터 열기/초기화(toggle-filters, filters-reset) | app.js | 부분 | 대상자 목록 검색·단계·상태·구역 필터만 |
| 기간(period, activity-period) | app.js | 미이식 |  |
| 정렬(sort, perf-sort) | app.js | 미이식 | 표 정렬 미구현 |
| 페이지 이동(page-go/prev/next) | app.js | 미이식 | 목록 페이징 미구현(전체 목록) |
| 열 설정(grid-reset, grid.js) | grid.js | 미이식 |  |
| 대상자 상세/수정/삭제(person-detail/edit/delete) | app.js | 부분 | 상세 팝업 대신 목록·폼. 이력은 변경 이력 메뉴 |
| 활동 선택·일괄 삭제(activity-select-results 등) | app.js | 미이식 |  |
| 단계일·마일스톤(person-milestones.js) | person-milestones.js | 미이식 |  |
| 대시보드 드릴다운(dashboard-drill) | dashboard.js | 미이식 |  |
| 지역활동 모드(regional-activity-mode) | regional-activity.js | 미이식 |  |
| 조직 선택기(org-select, org-picker.js) | org-picker.js | 미이식 | 구역 선택은 패키지/대상자 폼의 지역+구역 선택으로 대체 |
| 공통코드 선택(code-select) | codes.js | 미이식 |  |
| 일보 템플릿/미리보기/내보내기/폴더(daily-*) | daily*.js | 미이식 |  |
| 일보 구역 누적·가져오기 적용(daily-area-import-*) | daily-area-import.js | 미이식 |  |
| 엑셀 미리보기 적용(excel-preview.js) | excel-preview.js | 미이식 |  |
| 누적 엑셀(cumulative-xlsx.cjs) | src | 미이식 |  |
| 공유 확정(share-confirm) | app.js | 제외·충돌 | 충돌 보고 참조 |
| 테마 전환(theme-toggle) | theme.js | 미이식 | 기본 라이트 테마만 |
| 잠금/비밀번호 변경(lock, password) | app.js | 적응 | 세션 만료·로그아웃. 본인 비밀번호 변경 API 미구현 |

## 5. 후속 구현 우선순위(Codex 인계)

1. **WorkspaceRepository 인터페이스 + 메모리 구현 확장**(조직/명부, 공통코드, 목표, 콜링, 소셜링): 원본 `src/model.cjs`(1354줄)의 정규화·ID·이력 규칙을 Java 도메인으로 옮긴다. 파일 단위 이식 순서: model → codes → organization → person-updates/person-status → activities → goals → socialing → calling.
2. **집계 알고리즘**: dashboard.cjs, performance.cjs(1602줄), regional-analytics.cjs, finding-stats.cjs, stage-performance.cjs, diagnostics*.cjs, calling-report.cjs. 원본 가상 fixture(`tests/*.test.cjs`)로 Java 결과를 대조한다.
3. **엑셀/일보**: importer.cjs(1570줄), reports.cjs, import-preview.cjs, daily*.cjs, daily-area-*.cjs, cumulative-xlsx.cjs. Apache POI 사용. 업로드(multipart)·미리보기·중복/오류·확정·재실행 중복 방지·이력.
4. **계정 본인 비밀번호 변경**, 목록 페이징·정렬, 활동 일괄 삭제.
5. ~~MyBatis 어댑터(records)~~: 2026-11-26 1단계에서 코드 완료(`MyBatisRecordRepository`, `RecordsMapper.xml`). **실제 DB 실행 검증은 Codex 후속.** 다음 단계: organization(명부·조직·코드 관리) → 콜링/소셜링 → 목표 → 분석 → 엑셀/일보 순으로 같은 방식(Mapper XML + 어댑터, 가짜 SQL 금지)으로 이식.

## 6. 지침 충돌 보고(숨기지 않음)

- **자료실·공유·백업**: AGENTS.md 는 “기존 자료실의 생성·전환·관리와 `.cddshare` 공유 파일 기능은 웹 이관 범위에서 제외, 공유와 접근 관리는 중앙 DB와 사용자·구역별 권한으로 처리”라고 한다. 이번 작업 지시는 “대응이 필요한 자료실/백업/공유 기능은 사용자당 권한 경계와 암호화 업·다운로드 방식으로 설계”하라고 한다. 이번 작업에서는 어느 쪽도 구현하지 않았다. 권한 경계(패키지·지역+구역)는 구현되어 있고, 공유파일/백업의 암호화 업·다운로드는 사용자 결정 후 별도 설계가 필요하다.
- **기존 AGENTS 의 “초기 개발은 로컬 Node.js”와 최신 “서버 런타임은 Java”**: 최신 지시를 따랐다. 기존 Node 코드는 변경하지 않았고 이 앱은 Node 를 실행·감싸지 않는다.
- **이전 작업의 “업무 API 501” 지침과 이번 “기존 기능 실제 동작” 지침**: 이번 지침을 우선해 records 일부를 실제 구현했으나 대부분은 여전히 501 이다. 이는 완료가 아니다.

## 7. 기존 웹(Node) API 138개 대응

| # | 모듈 | 메서드 | 경로 | 프로그램 | 동작 | Java 상태 | Java 대응 |
|---|---|---|---|---|---|---|---|
| 1 | business | GET | /api/dashboard | dashboard | read | 미이식 | (없음) |
| 2 | business | GET | /api/dashboard/overview | dashboard | read | 미이식 | (없음) |
| 3 | business | GET | /api/people | people | read | 구현 | GET /api/programs/people/items |
| 4 | business | GET | /api/people/export | people | export | 부분 | GET /api/programs/people/export/items.xlsx |
| 5 | business | POST | /api/people | people | write | 구현 | POST /api/programs/people/items |
| 6 | business | PUT | /api/people/:id | people | write | 구현 | PUT /api/programs/people/items/{id} |
| 7 | business | GET | /api/history/recoverable | history | read | 부분 | GET /api/programs/people/items?includeDeleted=true |
| 8 | business | POST | /api/history/recoverable/:id/restore | history | read | 구현 | POST /api/programs/people/items/{id}/undelete |
| 9 | business | GET | /api/people/options | people | write | 구현 | GET /api/programs/people/options |
| 10 | business | GET | /api/people/:id/detail | people | read | 부분 | GET /api/programs/people/items/{id} + history/items?personId= |
| 11 | business | POST | /api/people/:id/lifecycle | people | write | 부분 | POST .../{id}/stage|dropout|return |
| 12 | business | DELETE | /api/people/:id | people | write | 구현 | DELETE /api/programs/people/items/{id} |
| 13 | organization | GET | /api/organization | organization | read | 미이식 | (없음) |
| 14 | organization | GET | /api/organization/export | organization | export | 미이식 | (없음) |
| 15 | organization | GET | /api/organization/members/:id/transfers | organization | read | 미이식 | (없음) |
| 16 | organization | POST | /api/organization/nodes | organization | write | 미이식 | (없음) |
| 17 | organization | PUT | /api/organization/nodes/:id | organization | write | 미이식 | (없음) |
| 18 | organization | DELETE | /api/organization/nodes/:id | organization | write | 미이식 | (없음) |
| 19 | organization | POST | /api/organization/members | organization | write | 미이식 | (없음) |
| 20 | organization | PUT | /api/organization/members/:id | organization | write | 미이식 | (없음) |
| 21 | organization | DELETE | /api/organization/members/:id | organization | write | 미이식 | (없음) |
| 22 | organization | POST | /api/organization/classes | organization | write | 미이식 | (없음) |
| 23 | organization | GET | /api/organization/template | organization | write | 미이식 | (없음) |
| 24 | organization | POST | /api/organization/import/preview | organization | write | 미이식 | (없음) |
| 25 | organization | POST | /api/organization/import/apply | organization | write | 미이식 | (없음) |
| 26 | organization | GET | /api/goals | goals | read | 미이식 | (없음) |
| 27 | organization | GET | /api/goals/export | goals | export | 미이식 | (없음) |
| 28 | organization | GET | /api/goals/matrix | goals | write | 미이식 | (없음) |
| 29 | organization | POST | /api/goals/batch | goals | write | 미이식 | (없음) |
| 30 | organization | POST | /api/goals/copy/preview | goals | write | 미이식 | (없음) |
| 31 | organization | POST | /api/goals/copy/apply | goals | write | 미이식 | (없음) |
| 32 | organization | POST | /api/goals | goals | write | 미이식 | (없음) |
| 33 | organization | PUT | /api/goals/:id | goals | write | 미이식 | (없음) |
| 34 | organization | DELETE | /api/goals/:id | goals | write | 미이식 | (없음) |
| 35 | calling | GET | /api/calling/records | callingManage | read | 미이식 | (없음) |
| 36 | calling | GET | /api/calling/people | callingManage | write | 미이식 | (없음) |
| 37 | calling | POST | /api/calling/records | callingManage | write | 미이식 | (없음) |
| 38 | calling | PUT | /api/calling/records/:id | callingManage | write | 미이식 | (없음) |
| 39 | calling | DELETE | /api/calling/records/:id | callingManage | write | 미이식 | (없음) |
| 40 | calling | GET | /api/calling/records/export | callingManage | export | 미이식 | (없음) |
| 41 | calling | GET | /api/calling/template | callingManage | write | 미이식 | (없음) |
| 42 | calling | POST | /api/calling/import/preview | callingManage | write | 미이식 | (없음) |
| 43 | calling | POST | /api/calling/report/preview | callingManage | read | 미이식 | (없음) |
| 44 | calling | POST | /api/calling/import/apply | callingManage | write | 미이식 | (없음) |
| 45 | calling | POST | /api/calling/report/export | callingManage | export | 미이식 | (없음) |
| 46 | calling | GET | /api/calling/stats | callingStats | read | 미이식 | (없음) |
| 47 | calling | GET | /api/calling/stats/export | callingStats | export | 미이식 | (없음) |
| 48 | socialing | GET | /api/socialing/roster | socialingManage | read | 미이식 | (없음) |
| 49 | socialing | GET | /api/socialing/roster/export | socialingManage | export | 미이식 | (없음) |
| 50 | socialing | GET | /api/socialing/stats | socialingStats | read | 미이식 | (없음) |
| 51 | socialing | GET | /api/socialing/stats/export | socialingStats | export | 미이식 | (없음) |
| 52 | socialing | POST | /api/socialing/programs | socialingManage | write | 미이식 | (없음) |
| 53 | socialing | PUT | /api/socialing/programs/:id | socialingManage | write | 미이식 | (없음) |
| 54 | socialing | POST | /api/socialing/intakes | socialingManage | write | 미이식 | (없음) |
| 55 | socialing | PUT | /api/socialing/intakes/:id | socialingManage | write | 미이식 | (없음) |
| 56 | socialing | DELETE | /api/socialing/intakes/:id | socialingManage | write | 미이식 | (없음) |
| 57 | socialing | GET | /api/socialing/intakes/:id/candidates | socialingManage | write | 미이식 | (없음) |
| 58 | socialing | POST | /api/socialing/intakes/:id/promote | socialingManage | write | 미이식 | (없음) |
| 59 | socialing | GET | /api/socialing/introducers | socialingManage | write | 미이식 | (없음) |
| 60 | daily | GET | /api/daily/info | daily | read | 미이식 | (없음) |
| 61 | daily | PUT | /api/daily/settings | daily | write | 미이식 | (없음) |
| 62 | daily | POST | /api/daily/convert | daily | read | 미이식 | (없음) |
| 63 | daily | GET | /api/daily/conversions/:id/workbook | daily | export | 미이식 | (없음) |
| 64 | daily | POST | /api/daily/import-preview | daily | write | 미이식 | (없음) |
| 65 | daily | POST | /api/daily/import-file | daily | write | 미이식 | (없음) |
| 66 | daily | GET | /api/daily/imports/:id/details | daily | read | 미이식 | (없음) |
| 67 | daily | POST | /api/daily/apply | daily | write | 미이식 | (없음) |
| 68 | daily | POST | /api/daily/text-preview | daily | read | 미이식 | (없음) |
| 69 | daily | POST | /api/daily/text-apply | daily | write | 미이식 | (없음) |
| 70 | daily | POST | /api/daily/changes-preview | daily | read | 미이식 | (없음) |
| 71 | daily | GET | /api/daily/changes/:id/workbook | daily | export | 미이식 | (없음) |
| 72 | daily | GET | /api/daily/analytics | daily | read | 미이식 | (없음) |
| 73 | daily | POST | /api/daily/notice | daily | read | 미이식 | (없음) |
| 74 | daily | GET | /api/daily/notices/:id/workbook | daily | export | 미이식 | (없음) |
| 75 | daily | POST | /api/daily/conversions/:id/cumulative | daily | export | 미이식 | (없음) |
| 76 | reports | GET | /api/reports/info | reports | read | 미이식 | (없음) |
| 77 | reports | GET | /api/reports/summary | reports | read | 미이식 | (없음) |
| 78 | reports | GET | /api/reports/export | reports | export | 미이식 | (없음) |
| 79 | reports | GET | /api/reports/templates/:id | reports | read | 미이식 | (없음) |
| 80 | reports | GET | /api/reports/daily-totals | reports | read | 미이식 | (없음) |
| 81 | reports | POST | /api/reports/import-preview | reports | write | 미이식 | (없음) |
| 82 | reports | POST | /api/reports/target-update-preview | reports | write | 미이식 | (없음) |
| 83 | reports | POST | /api/reports/apply | reports | write | 미이식 | (없음) |
| 84 | records | GET | /api/activities | activities | read | 구현 | GET /api/programs/activities/items |
| 85 | records | GET | /api/activities/options | activities | read | 미이식 | (없음) |
| 86 | records | GET | /api/activities/export | activities | export | 미이식 | (없음) |
| 87 | records | POST | /api/activities | activities | write | 구현 | POST /api/programs/activities/items |
| 88 | records | PUT | /api/activities/:id | activities | write | 구현 | PUT /api/programs/activities/items/{id} |
| 89 | records | POST | /api/activities/delete | activities | write | 미이식 | (없음) |
| 90 | records | GET | /api/regional-activity | regionalActivity | read | 미이식 | (없음) |
| 91 | records | GET | /api/regional-activity/export | regionalActivity | export | 미이식 | (없음) |
| 92 | records | POST | /api/regional-activity/save | regionalActivity | write | 미이식 | (없음) |
| 93 | records | POST | /api/regional-activity/remove | regionalActivity | write | 미이식 | (없음) |
| 94 | records | POST | /api/regional-activity/import-preview | regionalActivity | write | 미이식 | (없음) |
| 95 | records | POST | /api/regional-activity/import-apply | regionalActivity | write | 미이식 | (없음) |
| 96 | records | GET | /api/stage-movements | stages | read | 부분 | GET /api/programs/stages/summary |
| 97 | records | GET | /api/stage-movements/export | stages | export | 미이식 | (없음) |
| 98 | records | GET | /api/history | history | read | 구현 | GET /api/programs/history/items |
| 99 | records | GET | /api/history/export | history | export | 미이식 | (없음) |
| 100 | analytics | GET | /api/analytics/finding-stats | findingStats | read | 미이식 | (없음) |
| 101 | analytics | GET | /api/analytics/finding-stats/export | findingStats | export | 미이식 | (없음) |
| 102 | analytics | GET | /api/analytics/diagnostics | diagnostics | read | 미이식 | (없음) |
| 103 | analytics | GET | /api/analytics/diagnostics/export | diagnostics | export | 미이식 | (없음) |
| 104 | analytics | GET | /api/analytics/stage-performance | stagePerformance | read | 미이식 | (없음) |
| 105 | analytics | GET | /api/analytics/stage-performance/details | stagePerformance | read | 미이식 | (없음) |
| 106 | analytics | GET | /api/analytics/stage-performance/export | stagePerformance | export | 미이식 | (없음) |
| 107 | analytics | GET | /api/analytics/full-time | memberData | read | 미이식 | (없음) |
| 108 | analytics | GET | /api/analytics/full-time/export | memberData | export | 미이식 | (없음) |
| 109 | analytics | GET | /api/analytics/region-data | regionData | read | 미이식 | (없음) |
| 110 | analytics | GET | /api/analytics/region-data/export | regionData | export | 미이식 | (없음) |
| 111 | analytics | GET | /api/analytics/member-data | memberData | read | 미이식 | (없음) |
| 112 | analytics | GET | /api/analytics/member-data/export | memberData | export | 미이식 | (없음) |
| 113 | analytics | GET | /api/analytics/class-data | classData | read | 미이식 | (없음) |
| 114 | analytics | GET | /api/analytics/class-data/export | classData | export | 미이식 | (없음) |
| 115 | admin | GET | /api/admin/users | (관리) |  | 구현 | GET /api/admin/accounts |
| 116 | admin | POST | /api/admin/users | (관리) |  | 구현 | POST /api/admin/accounts |
| 117 | admin | PATCH | /api/admin/users/:id | (관리) |  | 구현 | PATCH /api/admin/accounts/{id} |
| 118 | admin | POST | /api/admin/users/:id/password | (관리) |  | 구현 | PUT /api/admin/accounts/{id}/password |
| 119 | admin | GET | /api/admin/permissions | (관리) |  | 구현 | GET /api/admin/packages (role 기반 → 패키지) |
| 120 | admin | PUT | /api/admin/permissions/:role | (관리) |  | 구현 | PATCH /api/admin/packages/{id} (role 기반 → 패키지) |
| 121 | admin | GET | /api/admin/codes | (관리) |  | 미이식 | (없음) |
| 122 | admin | POST | /api/admin/codes/stages | (관리) |  | 미이식 | (없음) |
| 123 | admin | PATCH | /api/admin/codes/stages/:id | (관리) |  | 미이식 | (없음) |
| 124 | admin | POST | /api/admin/codes/groups | (관리) |  | 미이식 | (없음) |
| 125 | admin | PATCH | /api/admin/codes/groups/:id | (관리) |  | 미이식 | (없음) |
| 126 | admin | DELETE | /api/admin/codes/groups/:id | (관리) |  | 미이식 | (없음) |
| 127 | admin | POST | /api/admin/codes/groups/:id/items | (관리) |  | 미이식 | (없음) |
| 128 | admin | PATCH | /api/admin/codes/groups/:id/items/:itemid | (관리) |  | 미이식 | (없음) |
| 129 | admin | DELETE | /api/admin/codes/groups/:id/items/:itemid | (관리) |  | 미이식 | (없음) |
| 130 | admin | GET | /api/admin/codes/export | (관리) |  | 미이식 | (없음) |
| 131 | admin | POST | /api/admin/codes/import/preview | (관리) |  | 미이식 | (없음) |
| 132 | admin | POST | /api/admin/codes/import/apply | (관리) |  | 미이식 | (없음) |
| 133 | admin | GET | /api/admin/fields | (관리) |  | 미이식 | (없음) |
| 134 | admin | POST | /api/admin/fields | (관리) |  | 미이식 | (없음) |
| 135 | admin | PATCH | /api/admin/fields/:id | (관리) |  | 미이식 | (없음) |
| 136 | admin | DELETE | /api/admin/fields/:id | (관리) |  | 미이식 | (없음) |
| 137 | admin | GET | /api/admin/settings | (관리) |  | 미이식 | (없음) |
| 138 | admin | PUT | /api/admin/settings | (관리) |  | 미이식 | (없음) |

## 2026-12-14 전도일보 입력·누적엑셀 정밀 보완

- 구성원 활동은 모바일에서 1 적극/2 후원/3 소극/4 비활동을 직접 선택한다. 기본 비활동을 유지하고 미기록 선택과 구성원 검색은 제거한다. 구성원 목록 상단 저장 막대가 스크롤 중 유지되며 일자·구역·미저장 인원을 보여 준다. 일괄 선택 도구는 접어서 보관한다. 다른 구역으로 이동하면 확인창이나 자동 저장 없이 조회하고 조회 성공 후 이전 구역의 미저장 활동을 지운다. 구역 조회 실패, 저장 실패, 같은 구역의 날짜 이동 취소 시 초안을 유지한다.
- 누적 반영은 선택한 하루의 최종 확정 일보만 허용한다. API의 from/to는 같은 날이어야 한다. 확정 일보와 변환 일보 모두 공통코드명을 사용하며, 알 수 없는 기계 코드는 빈칸으로 처리한다.
- 기존 누적 대상자의 상세 정보와 등록된 교사명·교사지역·교사구역·교사반을 보존한다. 찾A 이후 빈 교사 항목만 채우며, 교사명이 다르면 다른 교사의 소속을 섞지 않는다. 새 행은 같은 열의 기존 서식·정렬·날짜 형식을 상속하고 빈 값은 실제 빈 셀로 남긴다. 일반/암호화 파일 모두 열 때 수식을 재계산한다.
- 활동수는 지역장 고정 1행(3지역/지역장가편/반1/김신영/활동여부1) 뒤 숫자 구역·직책·이름 순으로 반영한다. 서기·지역서기·심방교관·교관은 같은 순위다. 일보 구성원 입력도 같은 직책 순서이며 지역장은 제외한다. 기존 중복 지역장 행은 추가 정보가 충돌하지 않을 때 안전하게 정리하고, 모호한 부가 정보는 검토 사항으로 보존한다.
- 신카접수·센터등록을 일보 조회·단계 변경·상세 날짜 입력·확정·누적엑셀에 포함한다.
- 미확정 일보에서 이전 단계로 되돌릴 때 기존 도달일을 유지하고 취소된 상신을 신규로 세지 않는다. 단계 날짜와 실제 원본 상태를 함께 정정하며, 확정된 과거 날짜나 미래 이력은 제거하지 못한다. 예전 잘못된 확정 기록도 해당 되돌림 대상만 조회·집계·엑셀에서 보정하며 원본 감사 이력과 저장된 확정 JSON은 보존한다. 과거 일보에 미래 상신일을 섞지 않는다.
- 콜링시트 최신 결과 셀은 결과와 이력 버튼을 열 안에서 줄바꿈해 인접 구역 열 침범을 방지한다. 모바일 인라인 전체 이력은 유지한다.
- 검증: Java 816개/128묶음, Node 126개 통과. 320/390/1440px 직접 선택·고정 저장·실패/지연/재시도·조회 전용·단계 선택, 콜링 열 60/80/124/184px 12조합 및 모바일 인라인 이력 확인. 최종 JAR 가상 실행에서 확정/최종확정/취소/하위 단계 정정/SC·SD/단일일자 다운로드 확인. 실제 누적 양식 8시트·기존 셀 42,916개 대조와 서식·수식·주석·조건부 서식·재반영 중복 없음 확인. 원본 업무 파일 수정·운영 업무 시험 입력·DDL 없음. 물리 iOS/Android 기기는 미검사.
- 상세 로컬 증빙: test-output/daily-cumulative-20261214/{java-summary,browser-summary,template-verify,rollback-case-verify,runtime}.json. 실제 자료·암호·복호화 사본은 저장소에 포함하지 않는다.

## 2026-12-17 신청서 직접 관리·콜링 담당 팝업
- 신청서 신규 등록/삭제와 명시적 업무 반영 구현. 직접 등록은 미반영으로 보관하고 날짜·구역·인도자를 선택한 뒤 보낼 곳에 따라 콜링시트, 전도일보와 대상자, 전체에 반영한다. 기존 홈페이지 자동 반영 유지. 상세 규칙 docs/APPLICATION_MANAGEMENT.md.
- 콜링 담당 선택창은 명부 로드 공간을 고려해 화면 하단에서는 위로 배치하고, 헤더의 마우스·터치 드래그와 화면 내부 위치 보정을 지원한다.
- 가상 서비스/HTTP/권한/중복 재시도, 쓰기 없는 SQL CTE의 대기·삭제·범위, Chrome320/390/1440 신청서 흐름과390/1440 마우스·터치 팝업 검증. 실제 자료 등록·삭제·DDL 없음. 증빙 test-output/application-controls-20261217/. 운영 반영은 해당 결과 문서에서 확인한다.
