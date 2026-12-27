// 같은 작업공간에서 배분·결과가 바뀐 뒤에만 다른 시트를 다시 열 때 갱신한다.
export let assignmentRevision = 0;
export function markAssignmentsChanged() { assignmentRevision++; }
