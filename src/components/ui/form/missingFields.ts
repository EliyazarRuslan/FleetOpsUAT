import { useMemo } from 'react';

/**
 * One required check. Pass `value` for a text field (blank = missing) or `ok`
 * for anything else (a toggle, a list). `when: false` switches the check off
 * (e.g. a field only shown after "Yes").
 */
export interface RequiredCheck {
  label: string;
  value?: string | null;
  ok?: boolean;
  when?: boolean;
}

function satisfied(check: RequiredCheck): boolean {
  if (check.ok !== undefined) return check.ok;
  return Boolean(check.value?.trim());
}

/** Labels of the required checks that are not yet satisfied, in form order. */
export function missingFields(checks: readonly RequiredCheck[]): string[] {
  return checks.filter((c) => c.when !== false && !satisfied(c)).map((c) => c.label);
}

/** "Missing: Plate, Workshop" — empty string when nothing is missing. */
export function missingSummary(labels: readonly string[]): string {
  return labels.length ? `Missing: ${labels.join(', ')}` : '';
}

/** Memoised `missingFields` for a form's submit gate. */
export function useMissingFields(checks: readonly RequiredCheck[]): string[] {
  const key = JSON.stringify(checks);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the serialised checks so callers can pass an inline array
  return useMemo(() => missingFields(checks), [key]);
}
