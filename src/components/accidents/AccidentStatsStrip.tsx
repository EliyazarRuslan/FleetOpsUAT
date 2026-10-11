'use client';

import StatStrip, { type StatStripItem } from '@/components/ui/stat/StatStrip';
import type { AccidentRegister } from '@/lib/accidentCases';
import { backlogStatItems, repairDoneStatItems, type StatSpec } from './accidentStats';
import type { AccidentStats } from './types';

interface AccidentStatsStripProps {
  stats?: AccidentStats;
  loading: boolean;
  register: AccidentRegister;
  section: string;
  onSectionChip: (section: string) => void;
  onClearFilters: () => void;
}

/**
 * KPI cards per register. Backlog leads with the numbers ops watch daily
 * (overdue repairs, cases physically in workshop, repairs waiting to be
 * billed); Repair done tracks the closure pipeline. Section cards filter the
 * table; the total card clears filters. Hidden when every value is zero.
 */
export default function AccidentStatsStrip({ stats, loading, register, section, onSectionChip, onClearFilters }: AccidentStatsStripProps) {
  const specs: StatSpec[] = register === 'BACKLOG' ? backlogStatItems(stats) : repairDoneStatItems(stats);
  const items: StatStripItem[] = specs.map((spec) => {
    if (spec.kind === 'total') return { label: spec.label, value: spec.value, onClick: onClearFilters };
    if (spec.kind === 'section') {
      return {
        label: spec.label,
        value: spec.value,
        onClick: spec.value > 0 || section === spec.section ? () => onSectionChip(spec.section) : undefined,
        selected: section === spec.section,
      };
    }
    return { label: spec.label, value: spec.value, tone: spec.tone };
  });
  return <StatStrip items={items} loading={loading} />;
}
