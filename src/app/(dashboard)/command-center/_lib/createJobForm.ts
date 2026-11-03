import { missingFields } from '@/components/ui/form/missingFields';
import { createJobChecks } from './jobFormFields';
import { SLOT_META } from './constants';
import { LEGACY_RENTAL_SLOT, OPEN_RENTAL_SLOT } from '@/lib/rentalState';

/** Pure helpers behind the Create Job modal — kept out of the component so
 *  the submit gate and payload shaping are unit-testable. */

/** One Workshop + Job Scope row of the create form (positional draft). */
export interface ScopePairDraft {
  workshop: string;
  scope: string;
}

/** Category of Job Scope suggestions: Recovery the moment the slot IS Breakdown —
 *  whether the modal opened in breakdown flow or the CCE picked Breakdown in the
 *  Time Slot select. */
export function scopeCategoryFor(breakdownFlow: boolean, timeSlot: string | undefined): 'RECOVERY' | 'DETAILING' {
  return breakdownFlow || timeSlot === 'BREAKDOWN' ? 'RECOVERY' : 'DETAILING';
}

/** Job PIC — the vehicle's Fleet CCE wins (filled by the plate lookup); the
 *  logged-in user is the fallback for plates without a fleet record. */
export function resolveJobPic(formJobPic: string | undefined, currentUserName: string): string {
  return formJobPic?.trim() || currentUserName;
}

/** At least one row carries a scope or a workshop. */
export function hasAnyScope(pairs: readonly ScopePairDraft[]): boolean {
  return pairs.some((p) => p.scope.trim() || p.workshop.trim());
}

/** Submit gate — required fields must be non-empty before the primary button
 *  enables. The Yes/No replacement decision is mandatory. */
export function isRequiredReady(form: Record<string, string>, hasScope: boolean): boolean {
  return missingFields(createJobChecks(form, hasScope)).length === 0;
}

/** Trimmed pairs with blank rows dropped — what gets serialised to workshop_scopes. */
export function cleanScopePairs(pairs: readonly ScopePairDraft[]): ScopePairDraft[] {
  return pairs.flatMap((p) => {
    const workshop = p.workshop.trim();
    const scope = p.scope.trim();
    return workshop || scope ? [{ workshop, scope }] : [];
  });
}

export interface SlotOption {
  value: string;
  label: string;
}

/**
 * Time-slot choices for the Add / Edit job Schedule. The merged "Open / Close
 * Rental" lane (RETURNS) is not offered next to Open Rental and Close Rental —
 * it only reads Open or Close from the replacement plate, so it duplicated
 * them. A job already sitting in RETURNS (or any lane not in the list) keeps
 * its lane listed so an untouched save does not move it.
 */
export function scheduleSlotOptions({ breakdownFlow, current }: { breakdownFlow: boolean; current?: string }): SlotOption[] {
  if (breakdownFlow) return SLOT_META.filter((m) => m.key === 'BREAKDOWN').map((m) => ({ value: m.key, label: m.label }));
  const options = SLOT_META
    .filter((m) => m.key !== LEGACY_RENTAL_SLOT || current === LEGACY_RENTAL_SLOT)
    .map((m) => ({ value: m.key, label: m.label }));
  if (current && !options.some((o) => o.value === current)) return [{ value: current, label: current }, ...options];
  return options;
}

/** Slot a new job starts in. A new job has no replacement plate yet, so the
 *  merged rental lane would read Open Rental anyway — start it there. */
export function initialCreateSlot(breakdownFlow: boolean, initialSlot: string | undefined): string {
  if (breakdownFlow) return 'BREAKDOWN';
  if (initialSlot === LEGACY_RENTAL_SLOT) return OPEN_RENTAL_SLOT;
  return initialSlot || '0930';
}

/** Keys the Add job form prefills — they don't count as unsaved input. */
const PREFILLED_KEYS = new Set(['timeSlot', 'status', 'date']);

/** Whether the Add job form holds typed input (closing then asks "Discard changes?"). */
export function isCreateDirty(form: Record<string, string | undefined>, pairs: readonly ScopePairDraft[]): boolean {
  const typed = Object.entries(form).some(([k, v]) => !PREFILLED_KEYS.has(k) && Boolean(v?.trim()));
  return typed || hasAnyScope(pairs);
}
