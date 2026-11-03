import type { AccidentRow } from './types';

/** KPI tiles that filter the loaded register client-side (no server param exists for them). */
export const ACCIDENT_KPIS = ['overdue', 'in-workshop', 'pending-arrangement'] as const;
export type AccidentKpi = (typeof ACCIDENT_KPIS)[number];

export const PENDING_ARRANGEMENT_SECTIONS: readonly string[] = [
  'AETOS (PENDING FOR ARRANGEMENT)',
  'CERTIS (PENDING FOR ARRANGEMENT)',
  'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
];

export function isAccidentKpi(value: string): value is AccidentKpi {
  return (ACCIDENT_KPIS as readonly string[]).includes(value);
}

const blank = (v: string | null) => v == null || v.trim() === '';

/** Same rules as the server's stats query (route.ts): overdue flag, in_ws, pending sections. */
const MATCHERS: Record<AccidentKpi, (r: AccidentRow) => boolean> = {
  overdue: (r) => r.isOverdue,
  'in-workshop': (r) => !blank(r.dateInWs) && blank(r.dateReturn),
  'pending-arrangement': (r) => PENDING_ARRANGEMENT_SECTIONS.includes(r.section ?? ''),
};

/** Rows matching the selected KPI tile; '' = no tile selected. */
export function filterByKpi(rows: AccidentRow[], kpi: AccidentKpi | ''): AccidentRow[] {
  if (!kpi) return rows;
  return rows.filter(MATCHERS[kpi]);
}
