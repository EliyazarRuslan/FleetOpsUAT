import { statusLabel } from '@/lib/status/statusTone';

/** GET /api/analytics payload. Fleet fields stay in the API; the page no longer shows them. */
export interface AnalyticsData {
  totalVehicles: number;
  fabricVehicles: number;
  totalCustomers: number;
  totalJobs: number;
  totalDetailingJobs: number;
  totalEvents: number;
  totalAccidents: number;
  vehiclesByType: { type: string | null; count: number }[];
  statusBreakdown: { code: string; count: number }[];
  servicingOverdue: { level: string; count: number }[];
  jobsByType: { type: string | null; count: number }[];
  jobsByStatus: { status: string | null; count: number }[];
  /** Not sent by the API today; the chart shows an empty state until it is. */
  jobsTrend?: { date: string; count: number }[];
  /** Not sent by the API today (7 × 24 matrix). */
  jobsByHour?: number[][];
}

export interface AnalyticsResponse {
  success: boolean;
  data: AnalyticsData;
  error?: string;
}

export const EXPORT_ITEMS = [
  { type: 'fleet', label: 'fleet report' },
  { type: 'jobs', label: 'jobs report' },
  { type: 'workshop', label: 'workshop report' },
  { type: 'servicing', label: 'servicing report' },
  { type: 'breakdowns', label: 'breakdowns report' },
];

export const FLEET_DASHBOARD_HREF = '/fleet?tab=overdue-summary';

export interface BarItem {
  label: string;
  count: number;
}

/** Jobs by type: drops zero/blank rows so an empty table reads as "no data". */
export function jobTypeItems(rows: AnalyticsData['jobsByType'] | undefined): BarItem[] {
  return (rows ?? [])
    .map((r) => ({ label: statusLabel(String(r.type ?? '').trim() || 'Unknown'), count: Number(r.count) || 0 }))
    .filter((r) => r.count > 0);
}

/**
 * Jobs by status in sentence case, plus the raw code per label so the donut
 * can keep its status colours.
 */
export function jobStatusItems(rows: AnalyticsData['jobsByStatus'] | undefined): { items: BarItem[]; rawByLabel: Map<string, string> } {
  const rawByLabel = new Map<string, string>();
  const items = (rows ?? [])
    .filter((r) => (Number(r.count) || 0) > 0)
    .map((r) => {
      const raw = String(r.status ?? 'UNKNOWN');
      const label = statusLabel(raw);
      rawByLabel.set(label, raw);
      return { label, count: Number(r.count) };
    });
  return { items, rawByLabel };
}

export function hasTrend(points: AnalyticsData['jobsTrend']): points is { date: string; count: number }[] {
  return !!points && points.some((p) => p.count > 0);
}

export function hasHeat(matrix: AnalyticsData['jobsByHour']): matrix is number[][] {
  return !!matrix && matrix.some((row) => row.some((v) => v > 0));
}

export async function fetchAnalytics(): Promise<AnalyticsResponse> {
  const res = await fetch('/api/analytics');
  let json: { success?: boolean; data?: AnalyticsData; error?: string } = {};
  try {
    json = await res.json();
  } catch {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
  return { success: true, data: json.data, error: json.error };
}
