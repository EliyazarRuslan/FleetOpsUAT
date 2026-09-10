import type { MaintenancePlan } from '@/lib/maintenance/types';

/** Strict defensive parsing for legacy text cells; empty/invalid cells stay unknown. */
export function importedInteger(value: unknown, minimum: number, maximum: number): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/,/g, '');
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= minimum && number <= maximum ? number : null;
}
export function importedDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
  const text = value.trim();
  const parsed = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) &&
    text >= '0001-01-01' &&
    parsed.toISOString().slice(0, 10) === text
    ? text
    : null;
}
export function importedPlanFields(
  row: Record<string, unknown>,
  today: string
): Pick<
  MaintenancePlan,
  'intervalMonths' | 'intervalKm' | 'lastDate' | 'lastKm' | 'nextDate' | 'nextKm' | 'source'
> {
  const lastDate = importedDate(row.lastDate);
  return {
    intervalMonths: importedInteger(row.intervalMonths, 1, 120),
    intervalKm: importedInteger(row.intervalKm, 1, 9_999_999),
    lastDate: lastDate && lastDate <= today ? lastDate : null,
    lastKm: importedInteger(row.lastKm, 0, 9_999_999),
    nextDate: importedDate(row.nextDate),
    nextKm: importedInteger(row.nextKm, 0, 9_999_999),
    source: row.source === 'Imported fleet servicing' ? row.source : 'Imported servicing',
  };
}
