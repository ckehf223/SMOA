import * as insights from '@legacy/growth-insights.js';
import * as locations from '@legacy/growth-locations.js';
import * as model from '@legacy/growth-model.js';
import * as plan from '@legacy/growth-plan.js';
import type { Row } from '../types/common';

/** 성장 분석 계산은 기존 화면의 모듈을 그대로 쓴다. 규칙이 두 벌로 갈라지지 않게 하기 위해서다. */
export type Program = 'regionData' | 'classData' | 'memberData';
export type Unit = string;
export interface MetricDef { key: string; label: string; unit: Unit }
export interface Window extends Row { from: string; to: string; rows: Row[]; total: Row }
export interface Change { current: number; previous: number; delta: number; rate: number | null; direction: 'up' | 'down' | 'steady' | 'zero' }
export interface Pair { district: string; group: string; selection: string; current: Row; previous: Row }
export interface BreakdownRow extends Pair { change: Change }
export interface Breakdown { rows: BreakdownRow[]; counts: Record<string, number>; gained: number; lost: number }
export type Stage = { key: string; label: string } & Change;
export interface Review { stages: Stage[]; selected: Stage; rising: Stage[]; falling: Stage[]; next?: Stage }
export interface SiteRow { label: string; known: boolean; counts: (number | null)[]; people: number[] }
export interface Locations { title: string; empty: boolean; total: number; peaks: (string | null)[]; note: string[]; good: string[]; check: string[]; actions: string[]; dimensions: Record<string, SiteRow[]> }
export interface DayEvidence { name: string; active: number | null; minutes: number | null; reports: number; findings: number }
export interface Evidence { hasPrior: boolean; days: DayEvidence[][]; movement?: Row }
export interface Coaching { strengths: Observation[]; risks: Observation[]; plans: { title: string; task: string; measure: string }[] }
export interface Observation { title: string; proof: string; meaning: string }
interface Profile { unit: string; title: string; lead: string[] }

type Fn<A extends unknown[], R> = (...args: A) => R;
export const offsets = insights.offsets as string[];
export const profiles = insights.profiles as Record<Program, Profile>;
export const valueOf = insights.value as Fn<[Row | null | undefined, string], number | null>;
export const formatUnit = insights.format as Fn<[number | null | undefined, Unit?], string>;
export const difference = insights.difference as Fn<[number | null | undefined, number | null | undefined, Unit], { text: string; delta?: number }>;
export const metricsFor = insights.metricsFor as unknown as Fn<[Program, { key: string; label: string }[], boolean], { title: string; entries: MetricDef[] }[]>;
export const insightsFor = insights.insights as unknown as Fn<[(Row | null | undefined)[], number, Program, boolean], { good: string[]; check: string[] }>;
export const findingAnalysis = locations.findingAnalysis as unknown as Fn<[Window[], string | null, number, Program], Locations>;
export const weeklyEvidence = plan.weeklyEvidence as unknown as Fn<[Window[], string | null, number], Evidence>;
export const coaching = plan.coaching as unknown as Fn<[(Row | null | undefined)[], number, Program, boolean, Evidence, Locations], Coaching>;
export const median = plan.median as Fn<[(number | null)[]], number | null>;
export const pairGroups = model.pairGroups as unknown as Fn<[Row], Pair[]>;
export const changeFor = model.changeFor as unknown as Fn<[{ current: Row; previous: Row }, string], Change>;
export const growthBreakdown = model.growthBreakdown as unknown as Fn<[Pair[], string], Breakdown>;
export const stageReview = model.stageReview as unknown as Fn<[{ current: Row; previous: Row }, { key: string; label: string }[], string], Review>;
export const nextStep = model.nextStep as unknown as Fn<[Stage, Breakdown | null], { type: string; count: number; lag?: BreakdownRow }>;
