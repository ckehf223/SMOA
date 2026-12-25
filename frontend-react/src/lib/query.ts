export type Values = Record<string, string>;

/** 빈 값은 보내지 않는다(기존 화면과 같은 규칙). */
export function queryString(values: Record<string, string | number | boolean | null | undefined>, omit: string[] = []): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== '' && value !== null && value !== undefined && !omit.includes(key)) params.set(key, String(value));
  }
  return params.size ? '?' + params : '';
}
