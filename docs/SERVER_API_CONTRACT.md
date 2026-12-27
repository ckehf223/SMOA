# SMOA 서버 API·저장소 계약

2026-11-26. `backend/` 의 Spring Boot 서버가 제공하는 인증·권한 패키지·프로그램·계정 API, 업무 모듈 URL 계약, 그리고 사용자가 테이블을 설계한 뒤 MyBatis XML 에 연결해야 하는 Mapper 계약입니다. **테이블·업무 기능이 완성되었다는 뜻이 아닙니다.** 기능별 현황은 `docs/FUNCTION_PARITY.md`, 화면·모듈 추가 위치는 `docs/MODULE_INTEGRATION_GUIDE.md`.

## 1. 공통

- 동일 출처. CORS 허용 없음. 세션 쿠키 `SMOASESSION`(HttpOnly, SameSite=Lax, Secure, 유휴 30분).
- 변경 요청(POST/PUT/PATCH/DELETE)은 `X-CSRF-TOKEN` 헤더 필수. 헤더 이름·값은 `GET /api/auth/csrf` 응답을 사용한다. **로그인 전, 로그인 후, 로그아웃 후에 각각 다시 받는다**(이전 토큰은 폐기됨).
- 요청 본문은 허용 목록: 정의되지 않은 필드는 400(`fail-on-unknown-properties`). 동작 이름은 소문자(`read`,`write`,`export`)를 받는다.
- 오류 본문: `{"code","message","fields"?}`. 입력 원문·스택·SQL 은 없다.
- 상태: 미인증 401, 권한 없음/CSRF 실패/구역 밖 생성 403, 입력 오류 400, 범위 밖 단건·없는 자료 404, 중복·보호 항목·마지막 총관리자 409, 로그인 제한 429, **데이터 연결이 없는 업무 모듈 501 `MODULE_NOT_CONNECTED`**.

## 2. 인증 API

| 메서드·경로 | 설명 |
|---|---|
| `GET /api/auth/csrf` | `{headerName, parameterName, token}` |
| `POST /api/auth/login` | **`application/x-www-form-urlencoded`**(`username`,`password`). 성공 200 + `me`, 실패 401 `LOGIN_FAILED`(존재·비활성·오답 동일), 제한 429 `LOGIN_LOCKED` |
| `POST /api/auth/logout` | 세션 폐기. CSRF 필요 |
| `GET /api/auth/me` | 현재 사용자와 현재 권한으로 볼 수 있는 즐겨찾기 목록 `menuFavorites`. 미인증 401 |
| `POST /api/auth/menu-favorites` | `{key, selected}`로 로그인한 본인의 즐겨찾기 한 건을 추가하거나 해제한다. `key`는 현재 접근 가능한 화면의 프로그램 ID이고 `selected`는 불리언이다. 폴더와 권한 없는 프로그램은 403, 성공 시 갱신된 프로그램 ID 배열을 반환한다. |

웹 로그인 순서: `GET csrf` → `POST login` → `GET csrf`(새 토큰) → `GET me`. 인증 토큰은 HttpOnly 쿠키뿐이며 `localStorage` 에 저장하지 않는다.

`me` 응답 — 본인에게 연결된 패키지와 합산 후 허용된 프로그램만 제공한다(다른 계정의 패키지·비밀번호·해시·secret 없음). `pkg`는 기존 클라이언트 호환 값이며, 복수 패키지는 `packages`, 화면·동작별 범위는 `actionScopes`를 사용한다.

```json
{
  "accountId": "uuid", "username": "login", "displayName": "표시명",
  "pkg": {"packageId": "uuid", "name": "1구역장, 콜링 담당"}, "packageActive": true,
  "packages": [{"packageId":"uuid","name":"1구역장"},{"packageId":"uuid2","name":"콜링 담당"}],
  "admin": false, "noMenu": false,
  "menuFavorites": ["people"],
  "menus": [{"programId":"people","name":"대상자 관리","group":"기록관리","page":"/pages/people.html","module":"records","actions":["export","read","write"]}],
  "permissions": {"people": {"access":true,"read":true,"write":true,"export":false}},
  "dataScope": {"type":"ORG","districts":[{"regionCode":"R1","districtCode":"D1"}]},
  "actionScopes": {"people":{"read":{"type":"ALL","districts":[]},"write":{"type":"ORG","districts":[{"regionCode":"R1","districtCode":"D1"}]},"export":{"type":"ORG","districts":[]}}},
  "storageMode": "local-memory", "devMemory": true
}
```

`noMenu=true` 이면 화면은 안내만 보여 준다(첫 허용 프로그램으로 이동하며 대시보드로 강제하지 않는다).

활성 패키지들의 화면·동작을 OR로 합치며, 데이터 범위는 그 동작을 허용한 패키지끼리만 합친다. 예를 들어 전체 조회와 1구역 저장을 함께 받으면 전체 조회·1구역 저장이다. API 필터는 요청 화면과 동작의 범위만 서비스에 전달한다. 편집 전용 조회는 WRITE 범위, 내보내기는 EXPORT 범위이며 여러 화면의 저장 권한이 필요한 업무는 범위의 교집합을 사용한다. 패키지 비활성화·제거는 다음 요청부터 반영된다.

## 3. 총관리자 API (`/api/admin/**`, 보호된 총관리자 시스템 패키지만)

총관리자 식별은 패키지 **이름이 아니라** 보호된 `superAdmin` 속성이다. 이 속성은 부트스트랩만 만들 수 있고 API 요청으로 바꿀 수 없다(요청에 `superAdmin` 이 있으면 400).

### 3.1 프로그램

| 메서드·경로 | 설명 |
|---|---|
| `GET /api/admin/programs` | 목록(비활성 포함). `moduleConnected` = 모듈에서 실제 연결된 프로그램인가 |
| `POST /api/admin/programs` | 등록 `{programId,name,group?,category?,pagePath,moduleId,actions?,superAdminOnly?,active?,sortOrder?}` → 201 |
| `PATCH /api/admin/programs/{programId}` | `name,group,category,pagePath,moduleId,actions,active,sortOrder`. `programId` 변경 시도 400 |
| `GET /api/admin/modules` | 등록된 모듈 목록(프로그램 등록 시 `moduleId` 선택지) |
| `GET /api/admin/reference` | 지역·구역 기준 정보(패키지 구역 선택용) |

- `programId`: `[A-Za-z0-9][A-Za-z0-9_-]{0,63}` (UUID·대문자·하이픈 허용, **불변**). 기존 24개 ID(`dashboard` … `permissions`) 유지, 관리 프로그램 `programs` 추가.
- `pagePath`: `/pages/<이름>.html`. 중복 409. `moduleId` 는 `ModulesConfig` 에 등록된 모듈만(아니면 400 `UNKNOWN_MODULE`). `actions` 는 `read/write/export`(access 는 항상 있으므로 400).
- 총관리자 전용 프로그램(`users`,`permissions`,`programs`)은 비활성화·전용 해제 불가(409 `PROTECTED_PROGRAM`).
- 비활성 프로그램은 모든 패키지에서 숨겨지고 페이지·API 직접 요청도 403. 동작을 줄이면 패키지에 남은 권한은 유효값으로 정규화된다.

### 3.2 권한 패키지

| 메서드·경로 | 설명 |
|---|---|
| `GET /api/admin/packages`, `GET .../{id}` | 목록/단건. `accountCount` 포함 |
| `POST /api/admin/packages` | `{name, active?, permissions?, dataScope?}` → 201 |
| `PATCH /api/admin/packages/{id}` | 주어진 `permissions`/`dataScope` 는 **통째로 교체** |
| `DELETE /api/admin/packages/{id}` | 계정이 연결되어 있으면 409 `PACKAGE_IN_USE`. 시스템 패키지 409 `SYSTEM_PACKAGE_PROTECTED` |

- `name`: 자유 문자열 1~50자(1구역장/콜링팀장 등 — enum 아님). 이름 중복(대소문자·공백 무시) 409. 이름이 같아도 권한은 생기지 않는다.
- `permissions`: `{ "<programId>": {"access","read","write","export"} }`. 규칙 위반은 400: 미등록 프로그램, 프로그램에 없는 동작, `access=false` 인데 다른 동작, `read=false` 인데 write/export, 총관리자 전용 프로그램.
- `dataScope`: `{"type":"ALL"}` 또는 `{"type":"ORG","districts":[{"regionCode","districtCode"}]}`. **구역은 지역+구역 복합키**(R1/D1 ≠ R2/D1). 존재하지 않거나 비활성인 지역·구역 400 `UNKNOWN_DISTRICT`. ALL 에 districts 400. ORG 에 배정이 0개면 허용되지만 아무 자료도 보이지 않는다.
- 패키지 수정·비활성·구역 변경은 연결된 모든 로그인 계정의 **다음 요청부터** 반영된다(요청마다 account→활성 패키지→활성 프로그램→동작→범위를 다시 계산).

### 3.3 계정

| 메서드·경로 | 설명 |
|---|---|
| `GET /api/admin/accounts`, `GET .../{id}` | 목록/단건(`packageIds`,`packages`, 호환용 `packageId`,`packageName` 포함, 비밀 값 없음) |
| `POST /api/admin/accounts` | `{username, displayName, password?, packageIds, active?}` → 201. 기존 `packageId` 단일 입력도 지원 |
| `PATCH /api/admin/accounts/{id}` | `displayName`, `active`, `packageIds` 또는 기존 `packageId` |
| `PUT /api/admin/accounts/{id}/password` | `{"newPassword"}` → 204. 기존 세션 모두 무효 |

- 계정은 패키지를 1~64개 연결한다. 중복 ID는 한 번만 적용한다. `packageId`와 `packageIds`를 함께 보내면 첫 ID가 같아야 한다. `role`/`permissions`/`dataScope`/`scope` 같은 직접 입력은 400. 미존재 패키지 400 `PACKAGE_NOT_FOUND`, 비활성 패키지 신규 할당은 400 `PACKAGE_INACTIVE`. 여러 계정이 같은 패키지를 쓸 수 있다.
- 기존 `USERMSTR.AUTH_CODE`는 첫 패키지 호환 값이며, 전체 목록은 기존 `SYSCFG`의 `LIB_ID=SYSTEM`, `CONFIG_CODE=UAP1_<USER_ID>`에 `{"packageIds":[...]}`로 저장한다. 목록이 없는 기존 계정은 `AUTH_CODE`로 읽는다. 새 테이블·일괄 변환은 필요 없다. 사용 계정 수와 마지막 총관리자 보호는 복수 패키지 멤버십 기준으로 계정을 한 번씩 센다.
- 로그인 ID `[A-Za-z0-9._-]{3,32}`(대소문자 무시 중복 409). 비밀번호 12~64자, 3종류 이상, ID 포함 금지.
- 마지막 활성 총관리자 비활성화·다른 패키지로 이동 → 409 `LAST_SUPER_ADMIN`.

## 4. 프로그램 페이지·업무 API 의 URL 계약 (필터가 강제)

| 대상 | 규칙 |
|---|---|
| 정적 자원 | `smoa.security.public-paths`(`/`,`/index.html`,`/login.html`,`/assets/**`)만 GET 공개. 사용자 자료는 포함하지 않는다 |
| 페이지 `/pages/<파일>.html` | 활성 프로그램의 `pagePath` 와 정확히 일치 + 활성 패키지의 access·read. 그 외 403(미인증 401) |
| `GET/HEAD /api/programs/{programId}/**` | access + read |
| `POST/PUT/PATCH/DELETE /api/programs/{programId}/**` | access + read + write |
| `/api/programs/{programId}/export/**` (GET/HEAD/POST) | access + read + export |
| `/api/admin/**` | 총관리자 시스템 패키지 |
| 그 밖 URL | 거부(미인증 401 / 인증 403) |

공통 모듈 엔드포인트(허용된 프로그램만):

| 경로 | 설명 |
|---|---|
| `GET /api/programs/{programId}/module` | `{programId,moduleId,title,connected,state(CONNECTED|NOT_CONNECTED),message}`. 구현 세부 없음 |
| `/api/programs/{programId}/data/**` | 데이터 연결이 없으면 **501 `MODULE_NOT_CONNECTED`**. 연결된 프로그램의 없는 경로는 404 |

### records 모듈(실제 동작: local-memory)

| 경로 | 프로그램·동작 |
|---|---|
| `GET /api/programs/people/options` | 단계 목록, 상태, **내 범위의 구역 선택지** |
| `GET/POST /api/programs/people/items`, `GET/PUT/DELETE .../items/{id}` | 대상자 조회(필터: regionCode,districtCode,stageId,status,q,includeDeleted)·등록·수정·소프트 삭제 |
| `POST .../items/{id}/stage` `{stageId,effectiveDate?,reason?}` | 단계 이동(이력 기록) |
| `POST .../items/{id}/dropout` `{effectiveDate,reason?}` | 탈락(이력 기록). 탈락한 건은 종료되며 다시 진행하려면 새 건으로 등록 |
| `POST .../items/{id}/return` | 기존 탈락 건의 복귀는 409 `DROPPED_TARGET_REQUIRES_NEW`로 거부 |
| `POST .../items/{id}/undelete` | 삭제 취소(이력 기록) |
| `GET /api/programs/people/export/items.xlsx` | 대상자 엑셀(범위 내, 연락처 열 없음, 수식 문자 무력화) — export 권한 |
| `GET/POST /api/programs/activities/items`, `GET/PUT/DELETE .../items/{id}` | 활동 기록(대상자의 구역 범위를 따름) |
| `GET /api/programs/history/items?personId=` | 변경 이력(범위 내) |
| `GET /api/programs/stages/summary?from=&to=` | 단계 이동 집계(범위 내) |

구역 범위는 서비스의 `ScopeEnforcer` 가 서버 계정(패키지) 기준으로 강제한다: 범위 밖 단건·수정·삭제·이동은 **404**(존재 여부 비공개), 범위 밖 구역 생성·이동은 **403**, 배정 0개는 목록 0건. 비활성·미등록 지역/구역의 자료는 범위가 ALL 이어도 보이지 않는다. 클라이언트가 보낸 지역·구역 파라미터는 범위를 넓히지 못하고 좁히기만 한다.

## 5. 저장소 계약 (사용자 테이블 연결 시)

local/prod 는 아래 Mapper 인터페이스의 **모든 메서드**에 대응하는 statement 와 필수 resultMap 이 XML 에 있어야 기동한다. 없으면 `MapperContractVerifier` 가 **누락 목록과 함께** 기동을 중단한다(DB 연결 없이 설정만 검사, 메모리 자동 전환 없음). 사용자 입력은 `#{}` 바인딩만. 테이블/정렬 이름을 문자열로 이어 붙이지 않는다. 후보 테이블명(PGMMSTR/AUTHMSTR/AUTHDTL/AUTHORG/USERMSTR)은 **미확정**이며 이 저장소는 DDL 을 포함하거나 실행하지 않는다. 참고 사용자 테이블: PSMSTR(조직원), ORGMSTR(지역, PK ORG_MSTR_CODE), ORGDTL(구역, PK(ORG_MSTR_CODE, ORG_CODE)) — 읽기만 한다.

| Mapper (namespace) | XML | 필수 resultMap | 주요 statement |
|---|---|---|---|
| `program.persistence.ProgramMapper` | `mapper/program/ProgramMapper.xml` | `programRow`(programId,name,groupName,category,pagePath,moduleId,actions,superAdminOnly,active,sortOrder) | selectProgramById, selectProgramByPagePath, selectAllPrograms, insertProgram, updateProgram |
| `permission.persistence.PackageMapper` | `mapper/permission/PackageMapper.xml` | `packageRow`(packageId,name,nameKey,active,superAdmin,scopeType), `packagePermissionRow`(packageId,programId,access/read/write/exportAllowed), `packageDistrictRow`(packageId,**regionCode,districtCode**) | selectPackageById/ByNameKey, selectAllPackages, selectPermissionsByPackageId, selectDistrictsByPackageId, insert/update/deletePackage, delete/insertPermission, delete/insertDistrict |
| `account.persistence.AccountMapper` | `mapper/account/AccountMapper.xml` | `accountRow`(id,username,usernameKey,displayName,**packageId**,passwordHash,active,credentialVersion) | selectAccountById/ByUsernameKey, selectAllAccounts, countAccountsByPackageId, countActiveSuperAdmins(잠금 조회 권장), insertAccount(usernameKey 중복→DuplicateKeyException), updateAccount(영향 행 1) |
| `reference.persistence.ReferenceMapper` | `mapper/reference/ReferenceMapper.xml` | `regionRow`(regionCode,name,active), `districtRow`(regionCode,districtCode,name,active) | selectRegions, selectDistricts (**SELECT 만**) |
| `module.mapper.*Mapper` (7개) | `mapper/module/*.xml` | 없음(generic Map) | `docs/MODULE_INTEGRATION_GUIDE.md` 모듈별 표 |

패키지·계정 저장은 한 트랜잭션(`UnitOfWork`/`AdminMutationLock`)에서 수행한다. 알 수 없는 `scopeType` 값은 데이터 손상으로 보고 실패(거부)한다.

### 구역 범위 자료(업무 테이블) 계약

업무 Repository 는 `ScopedRepository<T extends DistrictScoped, ID>` 를 구현하고 구역은 `DistrictKey(regionCode, districtCode)` 로 식별한다. SQL 은 `DataScope` 를 WHERE 에 반영해야 한다: `ALL` 이면 조건 없음, `ORG` 이면 **(지역코드, 구역코드) 쌍** IN 조건이며 **집합이 비면 항상 0건**. `ScopeEnforcer` 가 저장소 결과를 다시 걸러내므로 이중 방어다. 연락처 원문·암호문은 일반 API 응답·로그·변경 이력에 넣지 않는다(끝 네 자리만).

### 콜링 배분 관리의 미진행 건

- `GET /api/programs/callingAssign/worksheet?pending=only`는 권한 범위 안의 미진행 목록과 전체 건수 `pendingTotal`, 콜링자별 `pendingCallers` 배열을 반환한다. 항목은 `key`, `name`, `count`로 구성한다. 날짜·페이지·검색·콜링자 선택에 관계없이 같은 전체 집계가 표시된다.
- 응답의 키를 `pendingCaller`로 전달하면 현재 미진행 담당자가 맞는 행만 조회한다. `pending=exclude`는 배분하기에만 적용하고 일반·노션형 콜링시트에서는 무시한다.
- `POST /api/programs/callingAssign/assignments`의 기존 차수와 버전 검사를 유지한다. 담당 변경은 `reassign=true`와 새 담당자의 `callerEmployeeId`, 취소는 `remove=true`를 사용한다. 한 요청에서 최대 100건을 함께 처리한다. 그 사이 담당이나 결과가 바뀌면 충돌로 거절한다.

### 전도일보 출결 제외

- 전도일보의 ACCESS·READ·WRITE 권한이 있는 관리자만 설정을 조회하고 저장한다. 활성 구역 및 쓰기 범위를 서버가 확인한다.
- `GET /api/programs/dailyEvangelism/data/attendance-exclusions?date=YYYY-MM-DD`는 지정일 구역 명부와 각 구성원의 `excluded` 상태를 반환한다. 날짜는 명부 조회 기준이며 설정은 모든 보고일에 공통으로 적용된다.
- `PUT /api/programs/dailyEvangelism/data/attendance-exclusions`에 `date`와 `changes` 배열을 보낸다. 각 변경은 `regionCode`, `districtCode`, `employeeId` 문자열과 `excluded` 불리언으로 구성한다. 중복이나 명부 밖 구성원이 있으면 전체 요청을 거절한다. 구역별로 변경한 항목만 병합해 기존 SYSCFG에 저장하고 204를 반환한다.
- 전도일보 context의 `members`는 출결 입력 대상만, `excludedMemberCount`는 해당 명부에서 제외된 인원수를 나타낸다. 제외된 구성원이 포함된 활동 저장은 409 `ATTENDANCE_EXCLUDED`로 거절한다. 제외·해제는 편집 중인 대상자와 저장된 활동, 확정 원본을 변경하지 않는다.

### 전도일보 탈락 및 재상신

전도일보의 대상자 건은 최초 유효 탈락일에 종료된다. 탈락 당일에는 탈락으로 표시하고 다음 날의 대상자 목록·변경내역·내보내기에 같은 건을 다시 반영하지 않는다. 기간 집계에는 해당 기간 안의 최초 탈락을 한 번 반영한다. 같은 대상자 ID의 복귀, 탈락일 공란 전환, 탈락 후 단계 상신은 `DROPPED_TARGET_REQUIRES_NEW`로 거부하며, 다시 진행할 때는 새 대상자 ID로 신규 등록·재상신한다. 탈락일·사유 정정은 기존 권한과 확정일 제한 안에서 허용한다. 구역 보류함의 재상신은 별도 새 대상자를 생성하는 흐름을 유지한다. 과거 잘못 저장된 복귀·중복 탈락·임시 변경도 종료된 건을 되살리지 않으며 저장된 확정 문서 원본은 변경하지 않는다.

### 지역 전도일보 텍스트

`GET /api/programs/dailyEvangelism/data/text-report?date=YYYY-MM-DD&regionCode=지역코드`

- 전도일보 ACCESS/READ 및 READ 데이터 범위 ALL을 요구한다. 구역 범위의 부분 합계를 지역 전체로 반환하지 않는다. 선택 지역과 활성 구역을 확인한 뒤 읽기 전용으로 집계한다.
- 응답은 `date`, `regionCode`, `regionName`, `weekFrom`, `weekTo`, `dailyText`, `weeklyText`다. 주간은 선택일이 포함된 토~금 전체 범위이며 전주도 같은 길이로 비교한다.
- 확정일의 구성원 활동은 저장된 확정본을 우선한다. 기간별로 구성원 ID를 중복 제거하고 가장 낮은 상태 번호를 사용한다. `dailyText`의 신규 찾A·합B는 주간 실적과 같은 관리 대상과 단계 도달일을 기준으로 선택일의 이름을 집계한다. 각 단계에서 대상자 ID별로 한 번씩 세고, 0명인 단계는 해당 줄을 생략한다. 주간 합계는 0도 두 자리로 표시한다. 응답에 연락처는 포함하지 않는다.

## 6. 로깅·실행 환경 변수

| 변수 | 용도 |
|---|---|
| `SMOA_BOOTSTRAP_USERNAME`, `SMOA_BOOTSTRAP_PASSWORD` | local-memory 최초 총관리자(둘 다). 소스·yml 에 기본값 없음 |
| `SMOA_DB_HOST`, `SMOA_DB_PORT`, `SMOA_DB_NAME`, `SMOA_DB_USER`, `SMOA_DB_PASSWORD` | local/prod DB 접속. 코드·설정·테스트·로그에 실제 값 금지 |

프로파일: `local-memory`(가상 자료, DB 없음) / `local`(log4jdbc) / `prod`(일반 드라이버). 상세는 `backend/README.md`.
