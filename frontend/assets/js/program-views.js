const SHEET = 'callingSheet';
const NOTION_SHEET = 'callingSheetNotion';

/** 같은 업무 자료의 다른 보기다. 서버가 허용한 원본 메뉴의 페이지·API 권한을 그대로 사용한다. */
export function withProgramViews(me) {
  const menus = (me.menus || []).filter(item => item.programId !== NOTION_SHEET);
  const permissions = { ...me.permissions };
  const actionScopes = { ...me.actionScopes };
  delete permissions[NOTION_SHEET];
  delete actionScopes[NOTION_SHEET];
  const index = menus.findIndex(item => item.programId === SHEET);
  if (index >= 0) {
    const source = menus[index];
    menus.splice(index + 1, 0, {
      ...source,
      programId: NOTION_SHEET,
      sourceProgramId: SHEET,
      module: NOTION_SHEET,
      name: '콜링시트(노션)',
    });
    if (me.permissions?.[SHEET]) permissions[NOTION_SHEET] = { ...me.permissions[SHEET] };
    if (me.actionScopes?.[SHEET]) actionScopes[NOTION_SHEET] = { ...me.actionScopes[SHEET] };
  }
  return { ...me, menus, permissions, actionScopes };
}
