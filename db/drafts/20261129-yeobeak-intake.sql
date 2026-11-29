-- 검토용. 20261129-calling.sql의 CALLING_SHEET와 기존 PERSON_MSTR / CONSENTDOC / CONSENTLOG가 전제다.
-- 최초 접수에는 인도자와 찾기일·분류가 미정일 수 있다. 접수 시각은 CALLING_SHEET.APPLIED_DTTM에 분리한다.
ALTER TABLE `PERSON_MSTR`
    MODIFY COLUMN `PERSON_ID` bigint(20) NOT NULL AUTO_INCREMENT,
    MODIFY COLUMN `EMPL_ID` bigint(20) NULL,
    MODIFY COLUMN `FIND_DATE` varchar(8) NULL,
    MODIFY COLUMN `TYPE1` varchar(20) NULL,
    MODIFY COLUMN `TYPE2` varchar(20) NULL,
    MODIFY COLUMN `NAME` varchar(100) NULL,
    MODIFY COLUMN `RESIDENCE` varchar(120) NULL;

ALTER TABLE `CALLING_SHEET`
    ADD COLUMN IF NOT EXISTS `APPLICATION_DETAIL_ENC` text NULL COMMENT '여백 문답 원문 암호문',
    ADD COLUMN IF NOT EXISTS `SOURCE_ENC` longtext NULL COMMENT '콜링시트 편집 중 자유 문자열의 연락처 봉인본';

ALTER TABLE `CONSENTDOC`
    MODIFY COLUMN `DOC_ID` bigint(20) NOT NULL AUTO_INCREMENT,
    ADD COLUMN IF NOT EXISTS `SOURCE_VERSION` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '여백 폼의 동의 버전',
    ADD UNIQUE INDEX IF NOT EXISTS `UK_CONSENTDOC_SOURCE_VERSION` (`DOC_CODE`, `SOURCE_VERSION`);

ALTER TABLE `CONSENTLOG`
    MODIFY COLUMN `CONSENT_ID` bigint(20) NOT NULL AUTO_INCREMENT,
    MODIFY COLUMN `TARGET_NAME` varchar(100) NOT NULL,
    ADD COLUMN IF NOT EXISTS `APPLICATION_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '여백 접수번호 UUID',
    ADD COLUMN IF NOT EXISTS `CONSENT_IND` char(1) NULL COMMENT '동의 여부 Y/N',
    ADD UNIQUE INDEX IF NOT EXISTS `UK_CONSENTLOG_APPLICATION` (`APPLICATION_ID`);

-- 여백 폼에 표시된 v4 동의문. PUBLISHED_AT은 이 버전을 SMOA 접수에 등록한 시각이다.
INSERT INTO `CONSENTDOC` (`DOC_CODE`, `VERSION_NO`, `DOC_TITLE`, `DOC_BODY`, `PUBLISHED_AT`, `SOURCE_VERSION`)
SELECT 'YEOBEAK_APPLICATION', 4, '여백 체험 개인정보 수집·이용 동의',
       '수집·이용 목적: 여백 체험 신청 접수 및 확인, 체험 준비와 일정 조율, 참여 안내, 신청 관련 문의 응대, 추천 경로 확인
수집 항목: 필수: 이름, 전화번호, 성별, 생년월일, 거주지(동 단위), 희망 디렉팅, 1~2년 이내 계획, 선호 장소, 직종, 학업·종사 분야, 체험 가능 일정(직장인은 퇴근 시간)
선택: 추천인 코드, 비고란에 작성한 내용
보유·이용 기간: 신청 접수일로부터 2년. 수집 목적이 달성되어 정보가 더 이상 필요하지 않으면 그 전에 파기합니다. 법령에 따라 보존이 필요한 경우 해당 기간 동안 별도로 보관합니다.
동의 거부 권리: 동의를 거부할 수 있습니다. 동의하지 않으면 온라인 체험 신청을 접수할 수 없습니다. 선택 항목은 입력하지 않아도 신청할 수 있습니다.',
       UTC_TIMESTAMP(6), '2026-11-26-v4'
WHERE NOT EXISTS (SELECT 1 FROM `CONSENTDOC`
                  WHERE `DOC_CODE` = 'YEOBEAK_APPLICATION' AND `SOURCE_VERSION` = '2026-11-26-v4');
