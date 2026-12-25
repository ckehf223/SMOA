import type { District } from '../types/common';

export const districtKey = (row: Partial<District> | null | undefined) =>
  row?.regionCode && row.districtCode ? JSON.stringify([row.regionCode, row.districtCode]) : '';
export const districtName = (row: District) => [row.regionName || row.regionCode, row.districtName || row.districtCode].join(' / ');
export function splitDistrict(key: string): { regionCode: string; districtCode: string } {
  if (!key) return { regionCode: '', districtCode: '' };
  const [regionCode, districtCode] = JSON.parse(key) as [string, string];
  return { regionCode, districtCode };
}
