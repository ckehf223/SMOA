-- 콜링팀장용 "콜링 배분하기" 메뉴를 등록한다. 테이블은 바꾸지 않고 PGMMSTR 한 행을 추가한다.
-- 화면은 콜링시트(callingSheetNotion)와 같고 권한·구역은 이 메뉴의 것만 쓴다.
-- 패키지 권한은 넣지 않는다. 관리자가 권한 패키지 화면에서 콜링팀장 패키지에만 켠다.
-- 콜링 배분(콜링자용) 메뉴는 그 바로 뒤로 정렬한다.
-- 트랜잭션 안에서 파일 전체를 한 연결로 실행한다. 이미 있으면 아무것도 바꾸지 않는다.
-- 되돌리기: DELETE FROM AUTHDTL WHERE PGM_ID = 'callingAssign'; DELETE FROM PGMMSTR WHERE PGM_ID = 'callingAssign';
INSERT INTO PGMMSTR
    (PGM_ID, PGM_NAME_HAN, PGM_URL, GROUP_NAME, MODULE_ID, CATEGORY_CODE, PGM_SORT_NO,
     SUPER_ADMIN_IND, READ_USE_IND, WRITE_USE_IND, EXPORT_USE_IND, USE_IND,
     SYS_RUSR_ID, SYS_RUSR_DTTM, SYS_MUSR_ID, SYS_MUSR_DTTM)
SELECT 'callingAssign', '콜링 배분하기', '/pages/callingAssign.html', S.GROUP_NAME,
       'callingAssign', S.CATEGORY_CODE, S.PGM_SORT_NO + 1,
       S.SUPER_ADMIN_IND, 'Y', 'Y', S.EXPORT_USE_IND, 'Y',
       'SYSTEM', CURRENT_TIMESTAMP, 'SYSTEM', CURRENT_TIMESTAMP
FROM PGMMSTR S
WHERE S.PGM_ID = 'callingSheetNotion'
  AND NOT EXISTS (SELECT 1 FROM PGMMSTR WHERE PGM_ID = 'callingAssign');

UPDATE PGMMSTR D
JOIN PGMMSTR A ON A.PGM_ID = 'callingAssign'
SET D.PGM_SORT_NO = A.PGM_SORT_NO + 1, D.SYS_MUSR_ID = 'SYSTEM', D.SYS_MUSR_DTTM = CURRENT_TIMESTAMP
WHERE D.PGM_ID = 'callingDistribute' AND D.PGM_SORT_NO <= A.PGM_SORT_NO;
