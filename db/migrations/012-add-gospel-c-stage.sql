-- 전도 단계에 복C를 추가한다. 기존 대상자와 복음방 최초일(BS_DATE)은 변경하지 않는다.
-- 적용 전에 smoa.CDBASE의 JD01 행을 백업한다. 오류 발생 시 즉시 롤백한다.
-- 영따, 복B, 복A가 연속된 원본에서만 복B 앞에 한 칸을 만든다.
START TRANSACTION;
SELECT BASE_CODE, CODE_NAME_HAN, SORT_NO FROM CDBASE
 WHERE PATTERN_ID = 'JD01' ORDER BY SORT_NO, BASE_CODE FOR UPDATE;

SET @bb_rank = (SELECT SORT_NO FROM CDBASE WHERE PATTERN_ID = 'JD01' AND BASE_CODE = 'BB');
SET @add_bc = (SELECT IF(DATABASE() = 'smoa'
                    AND COUNT(*) = COUNT(DISTINCT SORT_NO)
                    AND SUM(BASE_CODE = 'BC' OR CODE_NAME_HAN = '복C') = 0
                    AND SUM(BASE_CODE = 'YD' AND SORT_NO = @bb_rank - 1) = 1
                    AND SUM(BASE_CODE = 'BA' AND SORT_NO = @bb_rank + 1) = 1, 1, 0)
                 FROM CDBASE WHERE PATTERN_ID = 'JD01');

UPDATE CDBASE
   SET SORT_NO = SORT_NO + 1, SYS_MUSR_ID = 'BC_STAGE_MIG', SYS_MUSR_IP = '127.0.0.1', SYS_MUSR_DTTM = UTC_TIMESTAMP()
 WHERE PATTERN_ID = 'JD01' AND SORT_NO >= @bb_rank AND @add_bc = 1
 ORDER BY SORT_NO DESC;

INSERT INTO CDBASE (PATTERN_ID, BASE_CODE, CODE_NAME_HAN, SORT_NO,
                    SYS_RUSR_ID, SYS_RUSR_IP, SYS_RUSR_DTTM, SYS_MUSR_ID, SYS_MUSR_IP, SYS_MUSR_DTTM)
SELECT 'JD01', 'BC', '복C', @bb_rank,
       'BC_STAGE_MIG', '127.0.0.1', UTC_TIMESTAMP(), 'BC_STAGE_MIG', '127.0.0.1', UTC_TIMESTAMP()
 WHERE @add_bc = 1;

-- 변경한 경우 영따 → 복C → 복B → 복A, 기존 정렬이 다르면 변경 없이 종료한다.
SELECT BASE_CODE, CODE_NAME_HAN, SORT_NO FROM CDBASE
 WHERE PATTERN_ID = 'JD01' ORDER BY SORT_NO, BASE_CODE;
COMMIT;
