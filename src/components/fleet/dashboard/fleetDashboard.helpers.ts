import type { StatusTone } from '@/components/ui/StatusBadge';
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
    ? `Vehicle status distribution: ${charts.statusDistribution.map((s) => `${s.value} ${s.name.toLowerCase()}`).join(', ')}`
    : 'Vehicle status distribution: no data';
  const topModelsSummary = charts.topModels.length
    ? `Top vehicle models: ${charts.topModels.slice(0, 3).map((m) => `${m.name} (${m.count})`).join(', ')}${charts.topModels.length > 3 ? `, plus ${charts.topModels.length - 3} more` : ''}`
    : 'Top vehicle models: no data';
  const replacementTotal = charts.replacementPool.reduce((s, p) => s + p.count, 0);
  const replacementAvgDays = charts.replacementPool.length
    ? Math.round(charts.replacementPool.reduce((s, p) => s + p.avgDaysOut, 0) / charts.replacementPool.length)
    : 0;
  const replacementSummary = charts.replacementPool.length
    ? `Replacement pool: ${replacementTotal} vehicles out across ${charts.replacementPool.length} statuses, avg ${replacementAvgDays} days out`
    : 'Replacement pool: no vehicles currently out';
  return { statusSummary, topModelsSummary, replacementSummary };
}

/** Utilization = vehicles assigned to a customer / total fleet (IDLE/unassigned excluded). */
export function fleetUtilization(d: DashboardData) {
  const assigned = d.assignedVehicles ?? Math.max(0, d.totalVehicles - (d.idleVehicles ?? 0));
  const idle = d.idleVehicles ?? Math.max(0, d.totalVehicles - assigned);
  const utilPct = d.totalVehicles > 0 ? Math.round((assigned / d.totalVehicles) * 100) : 0;
  return { assigned, idle, utilPct };
}
