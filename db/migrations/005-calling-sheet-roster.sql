-- Run before deploying the application that reads these columns.
ALTER TABLE CALLING_SHEET
    ADD COLUMN IF NOT EXISTS CALLING_NOTE varchar(2000) NULL COMMENT '콜링 작업 특이사항',
    ADD COLUMN IF NOT EXISTS CALL_RESULT varchar(100) NULL COMMENT '콜링시트 현재 결과';

ALTER TABLE CALLING_ASSIGN
    ADD COLUMN IF NOT EXISTS CALL_EMPL_ID bigint(20) NULL COMMENT 'PSMSTR 콜링자 ID';

-- Existing rows entered directly in the sheet used SHEET_MEMO for calling notes.
-- Leave applicant rows untouched because SHEET_MEMO holds their submitted remarks.
UPDATE CALLING_SHEET
   SET CALLING_NOTE = SHEET_MEMO
 WHERE APPLICATION_ID IS NULL AND CALLING_NOTE IS NULL AND NULLIF(SHEET_MEMO, '') IS NOT NULL;
