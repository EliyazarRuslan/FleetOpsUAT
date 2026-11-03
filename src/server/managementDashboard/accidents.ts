/**
 * Accidents tab loader — the accident analytics folds over the window, read
 * once (widened to the driver year) from the incident cases.
 */
import {
  accidentKpis, costTrend, frequencyByMonth, highRiskDrivers, hotspots, loadWindow,
} from '@/lib/accidents/analytics';
import type { AccidentsPayload, Window } from '@/lib/managementDashboard/types';
import { loadIncidentFacts } from '@/server/accidents/analytics';

const TOP = 10;

const MONTH_LABEL = new Intl.DateTimeFormat('en-SG', { timeZone: 'UTC', month: 'short', year: '2-digit' });
/** '2026-10' → 'Oct 26' (the dashboard's month-grain label). */
export const monthLabel = (month: string): string => MONTH_LABEL.format(new Date(`${month}-01T00:00:00Z`));

export async function loadAccidents(window: Window): Promise<AccidentsPayload> {
  const range = { from: window.from, to: window.to };
  const facts = await loadIncidentFacts(loadWindow(range));
  return {
    window,
    kpis: accidentKpis(facts, range),
    byMonth: frequencyByMonth(facts, range).map((r) => ({ ...r, label: monthLabel(r.month) })),
    drivers: highRiskDrivers(facts, range.to).slice(0, TOP),
    hotspots: hotspots(facts, range).slice(0, TOP),
    costByMonth: costTrend(facts, range).map((r) => ({ ...r, label: monthLabel(r.month) })),
  };
}
