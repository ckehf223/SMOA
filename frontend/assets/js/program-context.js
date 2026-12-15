/** Pass the selected server menu's own permissions and action scope to its module. */
export function programContext(me, programId) {
  const program=me.menus?.find(item=>item.programId===programId);
  if(!program)return null;
  const actionScopes=me.actionScopes?.[programId];
  return {programId,program,permissions:me.permissions?.[programId],actionScopes,
    me:{...me,dataScope:actionScopes?.read || me.dataScope}};
}
