import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { PENDING_ARRANGEMENT_SECTIONS, type AccidentKpi } from './accidentKpi';
import type { AccidentStats } from './types';

/** One KPI card: the total (clears filters), a section filter (server), or a KPI filter (client). */
export type StatSpec =
  | { kind: 'total'; label: string; value: number }
  | { kind: 'section'; label: string; value: number; section: string }
  | { kind: 'kpi'; label: string; value: number; kpi: AccidentKpi; tone?: 'danger' };

function sectionSpec(stats: AccidentStats | undefined, section: string, label: string): StatSpec {
  return { kind: 'section', label, value: stats?.bySection[section] ?? 0, section };
}

/**
 * Backlog KPIs — every card filters the list. Only "Overdue" carries a status tone.
 * The section card reads "Active" because the tab already says "Backlog".
 */
export function backlogStatItems(stats: AccidentStats | undefined): StatSpec[] {
  const pendingArrangement = PENDING_ARRANGEMENT_SECTIONS.reduce((sum, key) => sum + (stats?.bySection[key] ?? 0), 0);
  return [
    { kind: 'total', label: 'Total cases', value: stats?.total ?? 0 },
    { kind: 'kpi', label: 'Overdue', value: stats?.overdue ?? 0, kpi: 'overdue', tone: 'danger' },
    { kind: 'kpi', label: 'In workshop', value: stats?.inWorkshop ?? 0, kpi: 'in-workshop' },
    sectionSpec(stats, 'Active Backlog', 'Active'),
    { kind: 'kpi', label: 'Pending arrangement', value: pendingArrangement, kpi: 'pending-arrangement' },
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

interface StripState {
  section: string;
  kpi: AccidentKpi | '';
  /** Toggle a section filter (the page clears it when it is already selected). */
  onSection: (section: string) => void;
  onKpi: (kpi: AccidentKpi) => void;
  onClear: () => void;
}

/** Cards for StatStrip: the total clears filters; every other card toggles its filter. */
export function statStripItems(specs: StatSpec[], state: StripState): StatStripItem[] {
  return specs.map((spec): StatStripItem => {
    if (spec.kind === 'total') return { label: spec.label, value: spec.value, onClick: state.onClear };
    if (spec.kind === 'section') {
      return { label: spec.label, value: spec.value, onClick: () => state.onSection(spec.section), selected: state.section === spec.section };
    }
    return { label: spec.label, value: spec.value, tone: spec.tone, onClick: () => state.onKpi(spec.kpi), selected: state.kpi === spec.kpi };
  });
}
