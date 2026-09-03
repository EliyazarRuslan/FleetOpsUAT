import { AGING_STALE_DAYS } from '../../_lib/agingClass';

/* ----------------------------------------------------------------------------
 * WorkshopDashboard — payload types + pure helpers.
 * Data: GET /api/workshop/summary → ApiResponse<SummaryData>.
 * -------------------------------------------------------------------------- */

export interface StatusCount {
  status: string;
  count: number;
}

export interface WorkshopLoad {
  workshopName: string;
  active: number;
  avgDays: number;
}

export interface ReadySoonJob {
  id: string;
  vehicleNumber: string;
  workshopName: string;
  estimatedReadyAt: string;
}

export interface CceLoad {
  cce: string;
  active: number;
  avgDays: number;
}

export interface VehicleLoad {
  vehicleNumber: string;
  model: string;
  status: string;
  repairType: string;
  daysIn: number;
  estimatedReadyAt: string | null;
  nextWorkshopJob: string | null;
}

export interface NextJob {
  vehicleNumber: string;
  nextWorkshopJob: string;
  estimatedReadyAt: string | null;
}

export interface SummaryData {
  byStatus: StatusCount[];
  byWorkshop: WorkshopLoad[];
  readySoon: ReadySoonJob[];
  byCce: CceLoad[];
  byVehicle: VehicleLoad[];
  nextJobs: NextJob[];
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/** Canonical workflow order for the status mix row. */
const STATUS_ORDER = ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE', 'COMPLETED'];

/** Status → StatTile accent. Anything unmapped stays neutral charcoal. */
export const STATUS_ACCENT: Record<string, 'charcoal' | 'amber' | 'green' | 'red'> = {
  CHECK_IN: 'charcoal',
  PENDING: 'amber',
  ONGOING: 'charcoal',
  ADDITIONAL_QUOTE: 'red',
  COMPLETED: 'green',
};

export function sortByWorkflow(byStatus: StatusCount[]): StatusCount[] {
  return [...byStatus].sort((a, b) => {
    const ai = STATUS_ORDER.indexOf(a.status);
    const bi = STATUS_ORDER.indexOf(b.status);
    return (ai === -1 ? STATUS_ORDER.length : ai) - (bi === -1 ? STATUS_ORDER.length : bi);
  });
}

export const formatReadyDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' });

export const isOverdue = (iso: string) => new Date(iso).getTime() < Date.now();

export function fetchSummary(): Promise<ApiResponse<SummaryData>> {
  return fetch('/api/workshop/summary').then((res) => {
    if (!res.ok) throw new Error(`Failed to load workshop summary (${res.status})`);
    return res.json();
  });
}

/** Only the date window is surfaced (as a caption) — the summary is point-in-time. */
export function rangeCaption(filters: { from?: string | null; to?: string | null }): string {
  return filters.from && filters.to ? `${filters.from} → ${filters.to}` : 'Live · point-in-time';
}

export function isSummaryEmpty(summary: SummaryData): boolean {
  return (
    summary.byStatus.length === 0 &&
    summary.byWorkshop.length === 0 &&
    summary.byCce.length === 0 &&
    summary.byVehicle.length === 0 &&
    summary.readySoon.length === 0 &&
    summary.nextJobs.length === 0
  );
}

export interface CceRow {
  name: string;
  value: number;
  sub: string;
  tone: string | undefined;
}

export function buildCceRows(byCce: CceLoad[]): CceRow[] {
  return byCce.map((c) => ({
    name: c.cce,
    value: c.active,
    sub: `avg ${c.avgDays}d in`,
    tone: c.avgDays >= AGING_STALE_DAYS ? 'color-mix(in srgb, var(--color-danger) 85%, transparent)' : undefined,
  }));
}

export function buildWorkshopItems(byWorkshop: WorkshopLoad[]): { label: string; count: number }[] {
  return byWorkshop.map((w) => ({
    label: w.workshopName,
    count: w.active,
  }));
}
