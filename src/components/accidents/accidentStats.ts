import type { AccidentStats } from './types';

/** One KPI card: the total (clears filters), a section filter, or a plain metric. */
export type StatSpec =
  | { kind: 'total'; label: string; value: number }
  | { kind: 'section'; label: string; value: number; section: string }
  | { kind: 'metric'; label: string; value: number; tone?: 'danger' };

const PENDING_ARRANGEMENT_SECTIONS = [
  'AETOS (PENDING FOR ARRANGEMENT)',
  'CERTIS (PENDING FOR ARRANGEMENT)',
  'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
];

function sectionSpec(stats: AccidentStats | undefined, section: string, label: string): StatSpec {
  return { kind: 'section', label, value: stats?.bySection[section] ?? 0, section };
}

/**
 * Backlog KPIs. Only "Overdue" carries a status tone; the rest stay neutral.
 * The section card reads "Active" because the tab already says "Backlog".
 */
export function backlogStatItems(stats: AccidentStats | undefined): StatSpec[] {
  const pendingArrangement = PENDING_ARRANGEMENT_SECTIONS.reduce((sum, key) => sum + (stats?.bySection[key] ?? 0), 0);
  return [
    { kind: 'total', label: 'Total cases', value: stats?.total ?? 0 },
    { kind: 'metric', label: 'Overdue', value: stats?.overdue ?? 0, tone: 'danger' },
    { kind: 'metric', label: 'In workshop', value: stats?.inWorkshop ?? 0 },
    sectionSpec(stats, 'Active Backlog', 'Active'),
    { kind: 'metric', label: 'Pending arrangement', value: pendingArrangement },
    sectionSpec(stats, 'REPAIR DONE PENDING FOR BILLING', 'To bill'),
  ];
}

export function repairDoneStatItems(stats: AccidentStats | undefined): StatSpec[] {
  return [
    { kind: 'total', label: 'Total cases', value: stats?.total ?? 0 },
    sectionSpec(stats, 'Repair Completed', 'Repair completed'),
    sectionSpec(stats, 'WindScreen Claim', 'Windscreen'),
    sectionSpec(stats, 'Claiming TP', 'Claiming TP'),
    sectionSpec(stats, 'Case done and To Close MX', 'To close MX'),
    sectionSpec(stats, 'Case done and MX Closed', 'MX closed'),
  ];
}
