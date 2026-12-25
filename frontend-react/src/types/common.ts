/** 서버 집계 행. 열 구성이 화면마다 달라 필드별 타입은 화면에서 좁혀 쓴다. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export interface District { regionCode: string; districtCode: string; regionName?: string; districtName?: string; name?: string }
export interface Calendar { weekStart: number; today?: string }
