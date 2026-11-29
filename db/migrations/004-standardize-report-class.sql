-- Existing workbook labels are replaced with the corresponding PS02 keys.
START TRANSACTION;
CREATE TEMPORARY TABLE class_migration_checks (ok TINYINT NOT NULL CHECK (ok = 1));
INSERT INTO class_migration_checks (ok)
SELECT COUNT(*) = 3 FROM CDBASE
 WHERE PATTERN_ID = 'PS02' AND BASE_CODE IN ('1B','2B','3B')
   AND CODE_NAME_HAN = CONCAT(LEFT(BASE_CODE, 1), '반');

SET @old_intro = (SELECT COUNT(*) FROM PERSON_MSTR WHERE INTRO_CLASS_NAME IN ('1','2','3'));
SET @old_teacher = (SELECT COUNT(*) FROM PERSON_MSTR WHERE TEACHER_CLASS_NAME IN ('1','2','3'));
SET @total_before = (SELECT COUNT(*) FROM PERSON_MSTR);

UPDATE PERSON_MSTR
   SET INTRO_CLASS_NAME = CONCAT(INTRO_CLASS_NAME, 'B'),
       SYS_MUSR_ID = 'CLASS_CODE_MIG', SYS_MUSR_DTTM = UTC_TIMESTAMP()
 WHERE INTRO_CLASS_NAME IN ('1','2','3');
SET @intro_changed = ROW_COUNT();

UPDATE PERSON_MSTR
   SET TEACHER_CLASS_NAME = CONCAT(TEACHER_CLASS_NAME, 'B'),
       SYS_MUSR_ID = 'CLASS_CODE_MIG', SYS_MUSR_DTTM = UTC_TIMESTAMP()
 WHERE TEACHER_CLASS_NAME IN ('1','2','3');
SET @teacher_changed = ROW_COUNT();

UPDATE PGMMSTR SET PGM_NAME_HAN = '사후 분석'
 WHERE PGM_ID = 'afterAll' AND PGM_NAME_HAN = '전체 사후';
UPDATE PGMMSTR SET PGM_NAME_HAN = '콜링 데이터 분석'
 WHERE PGM_ID = 'callingStats' AND PGM_NAME_HAN = '콜링 데이터 현황';

INSERT INTO class_migration_checks (ok)
SELECT @old_intro = @intro_changed AND @old_teacher = @teacher_changed
   AND @total_before = (SELECT COUNT(*) FROM PERSON_MSTR)
   AND NOT EXISTS (SELECT 1 FROM PERSON_MSTR
     WHERE INTRO_CLASS_NAME IN ('1','2','3') OR TEACHER_CLASS_NAME IN ('1','2','3'));

COMMIT;
SELECT @intro_changed AS introducer_class_rows, @teacher_changed AS teacher_class_rows, @total_before AS total_targets;
