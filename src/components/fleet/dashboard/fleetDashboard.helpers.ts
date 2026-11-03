import type { StatusTone } from '@/components/ui/StatusBadge';
import { statusLabel } from '@/lib/status/statusTone';
import type { DashboardData } from './types';

export function overdueTone(days: number | null | undefined): StatusTone {
  if (days == null) return 'neutral';
  return days <= -30 ? 'danger' : 'warning';
}
export function overdueText(days: number | null | undefined): string {
  if (days == null) return '—';
  return `${Math.abs(days)}d`;
}

export const EMPTY_WORKLISTS: DashboardData['worklists'] = {
  servicingOverdue: [],
  recallsUnbooked: [],
  avpOverdue: [],
  ltaOverdue: [],
};

/** a11y summaries for the chart figures. */
export function chartSummaries(charts: DashboardData['charts']) {
  const statusSummary = charts.statusDistribution.length
    ? `Vehicle status distribution: ${charts.statusDistribution.map((s) => `${s.value} ${statusLabel(s.name).toLowerCase()}`).join(', ')}`
    : 'Vehicle status distribution: no data';
  const topModelsSummary = charts.topModels.length
    ? `Top vehicle models: ${charts.topModels.slice(0, 3).map((m) => `${m.name} (${m.count})`).join(', ')}${charts.topModels.length > 3 ? `, plus ${charts.topModels.length - 3} more` : ''}`
    : 'Top vehicle models: no data';
  return { statusSummary, topModelsSummary };
}

/**
 * Replacement pool as two plain figures: vehicles out, and their average
 * days out (weighted by vehicle count, so one long-out status with a single
 * car doesn't skew the fleet-wide figure).
 */
export function replacementPoolStats(pool: DashboardData['charts']['replacementPool']) {
  const vehiclesOut = pool.reduce((sum, p) => sum + Number(p.count || 0), 0);
  const dayWeight = pool.reduce((sum, p) => sum + Number(p.count || 0) * Number(p.avgDaysOut || 0), 0);
  const avgDaysOut = vehiclesOut > 0 ? Math.round(dayWeight / vehiclesOut) : 0;
  return { vehiclesOut, avgDaysOut };
}

/** Model names can be long ("TOYOTA HIACE 3.0 COMMUTER AUTO"); clip for the axis, full name in the tooltip. */
export function axisLabel(name: string, max = 28): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/** Utilization = vehicles assigned to a customer / total fleet (IDLE/unassigned excluded). */
export function fleetUtilization(d: DashboardData) {
  const assigned = d.assignedVehicles ?? Math.max(0, d.totalVehicles - (d.idleVehicles ?? 0));
  const idle = d.idleVehicles ?? Math.max(0, d.totalVehicles - assigned);
  const utilPct = d.totalVehicles > 0 ? Math.round((assigned / d.totalVehicles) * 100) : 0;
  return { assigned, idle, utilPct };
}
