-- 20261129-yeobeak-intake.sql 적용 후 사용한다. 접수 시점의 응답을 콜링 업무 편집과 분리한다.
CREATE TABLE IF NOT EXISTS `YEOBEAK_APPLICATION` (
    `APPLICATION_ID`         char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '여백 접수번호 UUID',
    `APPLIED_DTTM`           datetime(6) NOT NULL COMMENT '신청 접수일시 UTC',
    `PERSON_ID`              bigint(20) NOT NULL COMMENT '접수 시 생성한 PERSON_MSTR 대상자ID',
    `CONSENT_ID`             bigint(20) NOT NULL COMMENT 'CONSENTLOG 동의 기록 고유키',
    `CONSENT_IND`            char(1) NOT NULL COMMENT '개인정보 수집·이용 동의 여부',
    `CONSENT_VERSION`        varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '동의 문구 버전',
    `CONSENT_DTTM`           datetime(6) NOT NULL COMMENT '개인정보 동의일시 UTC',
    `SEX_CODE`               varchar(20) NOT NULL COMMENT '성별 코드 MM 남, FM 여',
    `BIRTH_DATE`             varchar(8) NOT NULL COMMENT '생년월일 YYYYMMDD',
    `PREFERRED_PLACE`        varchar(100) NOT NULL COMMENT '체험 선호 장소',
    `PHONE_ENC`              text NOT NULL COMMENT '신청 전화번호 암호문',
    `APPLICATION_DETAIL_ENC` text NOT NULL COMMENT '이름·거주지·희망 디렉팅·계획·직종·분야·가능 일정·추천인·비고 암호문',
    `SYS_RUSR_ID`            varchar(50) NOT NULL DEFAULT 'YEOBEAK' COMMENT '시스템등록ID',
    `SYS_RUSR_DTTM`          datetime(6) NOT NULL DEFAULT current_timestamp(6) COMMENT '신청 보관일시 UTC',
    PRIMARY KEY (`APPLICATION_ID`),
    KEY `IX_YEOBEAK_APPLICATION_PERSON` (`PERSON_ID`),
    KEY `IX_YEOBEAK_APPLICATION_DATE` (`APPLIED_DTTM`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='여백 신청서 전체 응답';
