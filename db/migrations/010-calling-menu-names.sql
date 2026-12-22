-- 기존 메뉴와 패키지 권한을 유지하고 알려진 이전 표시명만 변경한다.
UPDATE PGMMSTR
   SET PGM_NAME_HAN = CASE PGM_ID WHEN 'callingAssign' THEN '콜링 배분 관리'
                                  WHEN 'callingDistribute' THEN '내 콜링' END,
       SYS_MUSR_ID = 'SYSTEM', SYS_MUSR_DTTM = CURRENT_TIMESTAMP
 WHERE (PGM_ID = 'callingAssign' AND PGM_NAME_HAN IN ('콜링 배분하기', '콜링 배분'))
    OR (PGM_ID = 'callingDistribute' AND PGM_NAME_HAN IN ('콜링 배분', '콜링 배분 내역', '콜링 배분내역'));
