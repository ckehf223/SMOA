-- 기존 공통코드에 최초 한 번만 등록한다. 이미 운영 중인 그룹의 이름·순서·삭제 항목은 그대로 둔다.
INSERT INTO CDBASE (PATTERN_ID, BASE_CODE, CODE_NAME_HAN, SORT_NO,
    SYS_RUSR_ID, SYS_RUSR_IP, SYS_RUSR_DTTM, SYS_MUSR_ID, SYS_MUSR_IP, SYS_MUSR_DTTM)
SELECT 'CA02', seed.code, seed.label, seed.position_no,
       'smoa-migration-011', '0.0.0.0', UTC_TIMESTAMP(), 'smoa-migration-011', '0.0.0.0', UTC_TIMESTAMP()
FROM (
    SELECT '001' AS code, '부재' AS label, 10 AS position_no
    UNION ALL SELECT '002', '거절', 20
    UNION ALL SELECT '003', '차단', 30
    UNION ALL SELECT '004', '환비', 40
    UNION ALL SELECT '005', '거비', 50
    UNION ALL SELECT '006', '인비', 60
    UNION ALL SELECT '007', '재콜링 요청', 70
    UNION ALL SELECT '008', '차후 재콜링', 80
    UNION ALL SELECT '009', '문자티엠', 90
    UNION ALL SELECT '010', '구역자체콜링', 100
    UNION ALL SELECT '011', '개인콜링', 110
    UNION ALL SELECT '012', '기타', 120
    UNION ALL SELECT '013', '만픽', 130
) seed
WHERE NOT EXISTS (SELECT 1 FROM CDBASE WHERE PATTERN_ID = 'CA02');
