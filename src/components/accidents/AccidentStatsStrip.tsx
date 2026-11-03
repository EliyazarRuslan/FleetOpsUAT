'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import type { AccidentRegister } from '@/lib/accidentCases';
import type { AccidentKpi } from './accidentKpi';
import { backlogStatItems, repairDoneStatItems, statStripItems } from './accidentStats';
import type { AccidentStats } from './types';

interface AccidentStatsStripProps {
  stats?: AccidentStats;
  loading: boolean;
  register: AccidentRegister;
  section: string;
  kpi: AccidentKpi | '';
  onSectionChip: (section: string) => void;
  onKpiChip: (kpi: AccidentKpi) => void;
  onClearFilters: () => void;
}

/**
 * KPI cards per register. Backlog leads with the numbers ops watch daily
 * (overdue repairs, cases physically in workshop, repairs waiting to be
 * billed); Repair done tracks the closure pipeline. Every card filters the
 * list (click again to clear); the total card clears filters. Hidden when
 * every value is zero.
 */
export default function AccidentStatsStrip({ stats, loading, register, section, kpi, onSectionChip, onKpiChip, onClearFilters }: AccidentStatsStripProps) {
  const specs = register === 'BACKLOG' ? backlogStatItems(stats) : repairDoneStatItems(stats);
  const items = statStripItems(specs, { section, kpi, onSection: onSectionChip, onKpi: onKpiChip, onClear: onClearFilters });
  return <StatStrip items={items} loading={loading} />;
}
