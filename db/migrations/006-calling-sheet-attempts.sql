-- 차수별 입력과 실제 CALLING 기록의 영구 연결. 기존 표/행을 변경하거나 이름으로 이력을 추측하지 않는다.
-- FK 없이 ID 연결만 보관한다. CALLING 삭제 후에도 요청 영수증을 유지하여 재전송이 기록을 재생성하지 않게 한다.
CREATE TABLE IF NOT EXISTS CALLING_SHEET_CALL (
    CALL_ID bigint NOT NULL,
    SHEET_ID bigint NOT NULL,
    REQUEST_ID varchar(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    REQUEST_HASH char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    ACTOR_ID varchar(50) NOT NULL,
    SYS_RUSR_DTTM datetime NOT NULL,
    PRIMARY KEY (CALL_ID),
    UNIQUE KEY UK_CALLING_SHEET_CALL_REQUEST (REQUEST_ID),
    KEY IX_CALLING_SHEET_CALL_SHEET (SHEET_ID, CALL_ID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
COMMENT='콜링시트 차수 입력과 콜링 관리 기록 연결 및 중복 요청 영수증';
