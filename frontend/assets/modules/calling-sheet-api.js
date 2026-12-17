/** Both programs share records on the server; each route checks its own program grant. */
export function callingSheetApiBase(programId) {
  if(!['callingSheet','callingSheetNotion','callingAssign'].includes(programId))throw Error('콜링시트 메뉴를 다시 열어 주세요.');
  return '/api/programs/'+programId;
}
