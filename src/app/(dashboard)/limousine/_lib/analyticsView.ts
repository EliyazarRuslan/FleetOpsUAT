import type { MonthlyHours } from '@/lib/limousineAnalytics';

/** Pure view helpers for Analytics → Driver Hours / Car Hours. */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ALL_MONTHS = MONTHS.map((_, index) => index + 1);
const ALL_MONTH_SET = new Set(ALL_MONTHS);

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
const monthNumberOf = (row: MonthlyHours) => Number(row.month.slice(5, 7));
const inYear = (row: MonthlyHours, year: number) => row.month.startsWith(`${year}-`);

/** Years with any hours, plus the current one — newest first. */
export function reportYears(rows: readonly MonthlyHours[], currentYear: number): number[] {
  return Array.from(new Set(rows.map((row) => Number(row.month.slice(0, 4))).concat(currentYear))).sort((a, b) => b - a);
}

/** The drivers/cars with hours in the year, A→Z. */
export function entityNamesFor(rows: readonly MonthlyHours[], year: number): string[] {
  return Array.from(new Set(rows.filter((row) => inYear(row, year)).map((row) => row.name))).sort(byName);
}

/** Shown entities: all until the user picks, then the picked ones (list order kept). */
export function visibleEntitiesOf(entityNames: readonly string[], selected: readonly string[] | null): string[] {
  if (selected === null) return [...entityNames];
  const picked = new Set(selected);
  return entityNames.filter((name) => picked.has(name));
}

/** Toggle one entity in the visible set. */
export function toggleEntity(visible: readonly string[], name: string): string[] {
  const current = new Set(visible);
  if (current.has(name)) current.delete(name);
  else current.add(name);
  return Array.from(current);
}

export interface HoursChart {
  /** The rows inside the selection (empty = nothing to draw). */
  rows: MonthlyHours[];
  /** One point per selected month: `{ month: 'Jan', series0: 12.5, … }`. */
  data: Record<string, string | number>[];
}

/** Grouped-bar data for the selected months × visible entities of one year. */
export function hoursChart(
  rows: readonly MonthlyHours[], year: number, selectedMonths: readonly number[], visibleEntities: readonly string[],
): HoursChart {
  const monthSet = new Set(selectedMonths);
  const entitySet = new Set(visibleEntities);
  const chartRows = rows.filter((row) => inYear(row, year) && monthSet.has(monthNumberOf(row)) && entitySet.has(row.name));
  const totals = new Map<string, number>();
  for (const row of chartRows) {
    const key = `${row.name}\u0000${monthNumberOf(row)}`;
    totals.set(key, (totals.get(key) ?? 0) + row.hours);
  }
  const data = selectedMonths
    .filter((month) => ALL_MONTH_SET.has(month))
    .sort((a, b) => a - b)
    .map((month) => {
      const values: Record<string, string | number> = { month: MONTHS[month - 1] };
      visibleEntities.forEach((name, index) => {
        values[`series${index}`] = totals.get(`${name}\u0000${month}`) ?? 0;
      });
      return values;
    });
  return { rows: chartRows, data };
}
