# 여백 신청의 브라우저 전달

Cloudflare→SMOA 신규 연결의 TCP 재전송 지연을 신청 완료 대기에서 제거한다. 여백 신청 함수는 기존 구글시트 저장을 수행하면서, 동일한 정규화 신청 본문에만 사용할 수 있는 짧은 인증을 발급한다. 브라우저가 SMOA 접수 API로 직접 HTTPS 전송하고 양쪽 결과를 확인한 뒤 완료를 표시한다.

- 기존 `SMOA_APPLICATION_TOKEN`은 두 서버에만 보관한다. 브라우저에 전달하지 않는다.
- `Authorization: Yeobeak <expires>.<signature>` 형식이며 발급 후 120초 동안 유효하다.
- 서명 입력은 UTF-8 `SMOA-YEOBAEK-BROWSER-v1\n<Origin>\n<expires>\n<본문 SHA-256 소문자 hex>`다. HMAC-SHA256 결과를 패딩 없는 base64url로 인코딩한다.
- 본문 바이트, 출처, 만료가 모두 일치해야 JSON 해석과 접수 서비스 호출로 진행한다. 만료가 서버 현재 시각보다 180초를 넘게 앞서는 서명도 거절한다.
- 접수 API 한 경로의 POST/OPTIONS에만 대표 도메인, www, 기본 Pages 홈페이지 출처의 CORS를 허용한다. 쿠키는 사용하지 않는다. 다른 업무 API에는 CORS를 열지 않는다.
- 응답은 접수번호만 돌려준다. 신청 원문을 로그나 조회 응답에 추가하지 않는다.
- 같은 접수번호의 재시도는 기존 중복 방지 경로를 사용한다. 구글시트 실패 또는 SMOA 실패 시 입력을 유지하고 부분 실패를 표시한다.
- 구버전 페이지의 서버 간 Bearer 전송은 기존 경로로 유지한다. SMOA를 먼저 배포하고 접수 API와 CORS를 확인한 뒤 여백 함수·브라우저 스크립트를 배포한다.

`YeobeakIntakeApiTest`는 출처별 preflight, 본문 변조·출처 변경·만료·긴 유효기간 거부, 세션 미사용과 기존 Bearer 호환을 검증한다. 여백의 `browser-delivery.test.js`는 독립 HMAC 계산, 두 전달처의 실패 구분, 접수번호 보존 및 목적지 제한을 검증한다.
