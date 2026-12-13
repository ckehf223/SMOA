/** Cumulative workbooks apply exactly one selected report day. */
export function cumulativeExportScope(reportDate, area = '') {
  const date = String(reportDate || '');
  const stamp = Date.parse(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date)
    throw new Error('반영할 일보 일자를 선택해 주세요.');
  let pair;
  try { pair = area ? JSON.parse(area) : ['', '']; } catch { throw new Error('반영 범위를 다시 선택해 주세요.'); }
  if (!Array.isArray(pair) || pair.length !== 2 || pair.some(value => typeof value !== 'string'))
    throw new Error('반영 범위를 다시 선택해 주세요.');
  return { from: date, to: date, regionCode: pair[0], districtCode: pair[1] };
}
