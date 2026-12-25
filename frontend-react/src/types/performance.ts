import type { District, Row } from './common';
export interface Choice { value: string; label: string }
export interface MemberChoice extends Choice { regionCode: string; districtCode: string; className?: string; employment?: string }
export interface FilterOptions { classes: Choice[]; employments: Choice[]; classifications: Choice[]; members: MemberChoice[]; districts?: District[]; weekStart?: number }
export interface Metric { key: string; label: string }
export interface GroupRow { district: string; group: string; selection: string; values: Record<string, number> }
export interface PerformanceData { metrics: Metric[]; rows: GroupRow[]; total: Record<string, number>; transitions: { from: string; to: string; advanced: string }[]; period: { from?: string; to?: string }; participation?: { engagement: Row[]; goals: Row[] } }
