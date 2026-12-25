/** 지정한 항목 중 하나라도 검색어를 포함하는지 본다. */
export function anyText(row: Record<string, unknown>, term: string, keys: string[]): boolean {
  const keyword = term.trim().toLocaleLowerCase();
  return !keyword || keys.some(key => String(row[key] || '').toLocaleLowerCase().includes(keyword));
}
