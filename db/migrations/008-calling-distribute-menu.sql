-- 콜링 배분 메뉴를 등록한다. 테이블은 바꾸지 않고 PGMMSTR 한 행과 AUTHDTL 권한만 추가한다.
-- 자료·담당·결과는 콜링시트(callingSheetNotion) API와 그 권한을 그대로 쓰므로,
-- 처음 권한은 콜링시트의 접근·조회·쓰기 권한을 패키지별로 복사한다(내보내기 없음).
-- 트랜잭션 안에서 파일 전체를 한 연결로 실행한다. 메뉴가 이미 있으면 관리자가 바꾼 권한을 다시 복원하지 않는다.
-- 되돌리기: DELETE FROM AUTHDTL WHERE PGM_ID = 'callingDistribute'; DELETE FROM PGMMSTR WHERE PGM_ID = 'callingDistribute';
INSERT INTO PGMMSTR
    (PGM_ID, PGM_NAME_HAN, PGM_URL, GROUP_NAME, MODULE_ID, CATEGORY_CODE, PGM_SORT_NO,
     SUPER_ADMIN_IND, READ_USE_IND, WRITE_USE_IND, EXPORT_USE_IND, USE_IND,
     SYS_RUSR_ID, SYS_RUSR_DTTM, SYS_MUSR_ID, SYS_MUSR_DTTM)
SELECT 'callingDistribute', '콜링 배분', '/pages/callingDistribute.html', S.GROUP_NAME,
       'callingDistribute', S.CATEGORY_CODE, S.PGM_SORT_NO + 1,
       S.SUPER_ADMIN_IND, 'Y', 'Y', 'N', 'Y',
       'SYSTEM', CURRENT_TIMESTAMP, 'SYSTEM', CURRENT_TIMESTAMP
FROM PGMMSTR S
WHERE S.PGM_ID = 'callingSheetNotion'
  AND NOT EXISTS (SELECT 1 FROM PGMMSTR WHERE PGM_ID = 'callingDistribute');

SET @distribute_menu_created = ROW_COUNT();

INSERT INTO AUTHDTL
    (AUTH_CODE, PGM_ID, ACCESS_IND, READ_IND, WRITE_IND, EXPORT_IND,
     SYS_RUSR_ID, SYS_RUSR_DTTM, SYS_MUSR_ID, SYS_MUSR_DTTM)
SELECT D.AUTH_CODE, 'callingDistribute', D.ACCESS_IND, D.READ_IND, D.WRITE_IND, 'N',
       'SYSTEM', CURRENT_TIMESTAMP, 'SYSTEM', CURRENT_TIMESTAMP
FROM AUTHDTL D
WHERE @distribute_menu_created = 1 AND D.PGM_ID = 'callingSheetNotion'
  AND NOT EXISTS (SELECT 1 FROM AUTHDTL N
                  WHERE N.AUTH_CODE = D.AUTH_CODE AND N.PGM_ID = 'callingDistribute');
