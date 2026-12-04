# 계정·권한 삭제와 찾B 신규 삭제 상신

사용자 관리에서 총관리자가 계정을 삭제할 수 있다. 기존 업무 기록의 작성자 정보는 보존하며 삭제된 계정의 세션은 다음 요청부터 무효화된다. 로그인 중인 본인, 로그인 ID `admin`, 마지막 활성 총관리자 계정은 삭제할 수 없다. 권한 패키지는 목록과 편집 화면에서 삭제하며 시스템 총관리자 패키지와 계정이 연결된 패키지는 보호한다.

전도일보의 **찾B 신규** 대상자는 `삭제 상신`으로만 제거한다. 사유를 작성해 제출해도 데이터와 집계는 유지된다. 일보의 `삭제 상신` 탭에서 권한 범위에 포함된 구역의 대기·승인·반려 이력을 조회한다. **현재 활성 총관리자 시스템 패키지를 가진 로그인 ID `admin`**만 상세를 확인하고 승인 또는 반려할 수 있다. 반려 사유는 필수다.

승인하면 전도일보 신규 등록, 대상자, 콜링시트·차수 배정·해당 대상자에 연결된 콜링 기록을 하나의 트랜잭션에서 제거한다. 확정된 일보의 대상자·변경 이력·내보내기 상세와 편집 중인 초안에서도 해당 대상자만 제거한다. 구성원 활동 기록은 유지한다. **여백 신청서 원본과 동의는 보관**하며, 목록에 `원본 보관`으로 표시한다. 기존 신청 암호문·신청 ID·동의 내용은 변경하지 않는다. 보관 신청서의 구역 권한은 삭제 전 구역을 그대로 따른다. 구글시트·노션에는 요청을 보내지 않는다.

상신 후 대상자나 연결 기록이 바뀌면 승인을 차단한다. 다음 단계 도달·단계 변경·탈락·복귀 이력이 있거나 다른 대상자·시트와 콜링 연결이 충돌하면 찾B 신규 삭제로 처리할 수 없다. 중복 대기 상신과 이미 처리한 요청의 재승인은 거부한다. 검토 중인 일보는 승인·반려 후 확정할 수 있다. 초안 신규의 기존 DELETE 경로로 상신을 우회할 수 없다.

저장에는 기존 `SYSCFG`를 재사용한다. `FBDEL1_<UUID>`는 상신·처리 이력이며 신청자/처리자/서버 시각/사유/검토 당시 지문을 저장한다. 지문과 내부 계정 ID는 일반 조회 응답에서 제외한다. `YAR1_<APPLICATION_ID>`는 취소된 여백 원본을 기존 권한으로 계속 조회하기 위한 구역·연락처 끝 네 자리만 보관한다. 원본은 `YEOBEAK_APPLICATION`과 `CONSENTLOG`에 유지하며, 원래 대상자 ID는 보관 시점의 역사 식별자다. 새 테이블·스키마 변경은 없다.

| API | 동작 |
| --- | --- |
| `DELETE /api/admin/accounts/{id}` | 총관리자의 계정 삭제 |
| `DELETE /api/admin/packages/{packageId}` | 미사용 일반 패키지 삭제(기존 API) |
| `GET /api/programs/dailyEvangelism/data/deletion-requests?status=PENDING` | 권한 범위의 상신 목록. `ALL`, `APPROVED`, `REJECTED` 지원 |
| `POST /api/programs/dailyEvangelism/data/targets/{personId}/deletion-requests` | `date`, `regionCode`, `districtCode`, `reason`으로 상신 |
| `GET /api/programs/dailyEvangelism/data/deletion-requests/{id}` | 상신 상세와 현재 삭제 영향·검토 가능 여부 |
| `POST /api/programs/dailyEvangelism/data/deletion-requests/{id}/review` | `decision: APPROVE/REJECT`, `note`로 최종 admin 처리 |

신규 상신과 승인·반려는 기존 프로그램 쓰기 권한·구역 검사를 통과해야 한다. 변경 API의 세션/CSRF 규칙을 그대로 적용한다. 운영 계정·업무 데이터로 실제 삭제를 시도하지 않고 가상 API·서비스 검사와 세션 전용 임시 테이블로 검증한다.
