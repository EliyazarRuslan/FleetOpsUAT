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
  return (
    Boolean(form.vehicleNumber?.trim()) &&
    hasScope &&
    (form.replacementDecision === 'NEEDED' || form.replacementDecision === 'NONE') &&
    Boolean(form.date?.trim()) &&
    Boolean(form.timeSlot?.trim())
  );
}

/** Trimmed pairs with blank rows dropped — what gets serialised to workshop_scopes. */
export function cleanScopePairs(pairs: readonly ScopePairDraft[]): ScopePairDraft[] {
  return pairs.flatMap((p) => {
    const workshop = p.workshop.trim();
    const scope = p.scope.trim();
    return workshop || scope ? [{ workshop, scope }] : [];
  });
}
