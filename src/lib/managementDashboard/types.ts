/**
 * Management Dashboard — payload contracts shared by the API routes
 * (src/server/managementDashboard) and the page (src/app/(dashboard)/management-dashboard).
 * Spec: docs/superpowers/specs/2026-09-04-management-dashboard-design.md
 *
 * Amounts are SGD dollars (plain numbers, 2 dp). Dates are yyyy-mm-dd SGT.
 */

import type { AccidentKpis, CostTrendRow, DriverRow, FrequencyRow, HotspotRow } from '@/lib/accidents/analytics';

export const TAB_MODULES = {
  jobs: 'mgmt-dash-jobs',
  cce: 'mgmt-dash-cce',
  incentives: 'mgmt-dash-incentives',
  crew: 'mgmt-dash-crew',
  /** Accident management's own module — the tab exists only while that feature is on. */
  accidents: 'accidents',
} as const;
export type DashTab = keyof typeof TAB_MODULES;

export type Grain = 'day' | 'week' | 'month';
export type Cat = 'all' | 'detailing' | 'recovery';
export type JobCategory = 'DETAILING' | 'RECOVERY';

/** Resolved, inclusive query window. */
export interface Window {
  from: string;
  to: string;
  grain: Grain;
  cat: Cat;
  /** yyyy-mm of `from` — the month the incentive band and full-month stats use. */
  month: string;
}

/* ── Daily Jobs ────────────────────────────────────────────────────────── */

export interface JobsBucket {
  /** '2026-09-04' / '2026-W36' / '2026-09' */
  key: string;
  /** '4 Sep' / '31 Aug–4 Sep' / 'Sep 26' */
  label: string;
  created: number;
  createdDetailing: number;
  createdRecovery: number;
  completed: number;
  cancelled: number;
  failed: number;
  open: number;
  completionPct: number;
  failedPct: number;
  cancelledPct: number;
}

export interface JobRow {
  id: string;
  ref: string | null;
  date: string;
  slot: string | null;
  category: JobCategory;
  vehicle: string | null;
  company: string | null;
  cce: string | null;
  crew: string[];
  status: string | null;
}

export interface HeatMatrix {
  rows: string[];
  cols: string[];
  matrix: number[][];
}

export interface DailyJobsPayload {
  window: Window;
  hero: {
    createdToday: number;
    completedToday: number;
    openBacklog: number;
    completionPctMtd: number;
    completionPctPrevMonth: number;
  };
  buckets: JobsBucket[];
  /** rows Mon..Sun, cols 0930/1130/1330/Breakdown/Other — created jobs. */
  slotHeat: HeatMatrix;
  /** Day grain only; capped at 200 rows per bucket. */
  jobsByBucket: Record<string, JobRow[]>;
}

/* ── CCE Productivity ─────────────────────────────────────────────────── */

export interface CceRow {
  name: string;
  email: string | null;
  month: number;
  today: number;
  avgPerActiveDay: number;
  activeDays: number;
  dispatched: number;
  /** Last 30 days of created counts, oldest first. */
  spark: number[];
}

export interface ManpowerPoint {
  key: string;
  label: string;
  activeCce: number;
  jobs: number;
  avgPerCce: number;
}

export interface CcePayload {
  window: Window;
  manpower: ManpowerPoint[];
  leaderboard: CceRow[];
  /** rows = leaderboard order, cols = bucket labels. */
  matrix: HeatMatrix;
}

/* ── Incentives ───────────────────────────────────────────────────────── */

export interface CrewIncentive {
  mobileUserId: string;
  name: string;
  detailing: number;
  /** Recovery table net — already includes rosterDuty. */
  recovery: number;
  rosterDuty: number;
  deductions: number;
  /** detailing + recovery */
  total: number;
}

export interface IncentiveTrendPoint {
  month: string;
  total: number;
  detailing: number;
  recovery: number;
}

export interface IncentivesPayload {
  month: string;
  tiles: {
    /** Earned to date: ledger net minus roster duty planned after today. */
    totalMtd: number;
    /** Ledger month total (Σ crew total) — what the donut and crew table add up to. */
    monthTotal: number;
    /** Roster duty on days after today: monthTotal − totalMtd (before per-crew flooring). */
    plannedRosterDuty: number;
    projectedMonthEnd: number;
    prevMonthTotal: number;
    /** 0–1 share of Σ total that is roster duty. */
    rosterShare: number;
    deductions: number;
  };
  /** Sorted total desc. */
  crew: CrewIncentive[];
  split: { detailing: number; recovery: number; rosterDuty: number };
  /** 6 months, oldest first, current last. */
  trend: IncentiveTrendPoint[];
}

/* ── Crew Performance ─────────────────────────────────────────────────── */

export interface CrewRow {
  mobileUserId: string;
  name: string;
  assigned: number;
  completed: number;
  failed: number;
  completionPct: number;
  detailing: number;
  recovery: number;
  workedDays: number;
  avgPerWorkedDay: number;
  otHours: number;
  rank: number;
}

export interface CompletionTrendPoint {
  key: string;
  label: string;
  completionPct: number;
  completed: number;
  assigned: number;
}

export interface CrewPayload {
  window: Window;
  leaderboard: CrewRow[];
  completionTrend: CompletionTrendPoint[];
  /** True when the window is not a whole month — workedDays / otHours are 0. */
  partial?: boolean;
}

export interface DashApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/* ── Accidents (accident management on) ───────────────────────────────── */

export interface AccidentsPayload {
  window: Window;
  kpis: AccidentKpis;
  /** Incidents per month of the window, by severity. */
  byMonth: Array<FrequencyRow & { label: string }>;
  /** Top drivers over the 12 months ending on the window end. */
  drivers: DriverRow[];
  /** Top locations in the window. */
  hotspots: HotspotRow[];
  /** Cost per month of the window, by claim type (SGD). */
  costByMonth: Array<CostTrendRow & { label: string }>;
}

