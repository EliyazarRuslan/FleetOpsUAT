/** Draft state of a one-field "name" add/edit dialog (Workshops, Job types, Salespersons). */
export interface NameDraft {
  /** The value that would be saved. */
  trimmed: string;
  /** Differs from what the dialog opened with — guards Cancel / Escape. */
  dirty: boolean;
  /** Long enough and actually changed (an unchanged rename saves nothing). */
  canSubmit: boolean;
  /** Why the primary is disabled, or null when it isn't. */
  hint: string | null;
}

export function nameDraft(value: string, initial = '', minLength = 1): NameDraft {
  const trimmed = value.trim();
  const dirty = trimmed !== initial.trim();
  if (trimmed.length < minLength) {
    const hint = trimmed.length === 0 ? 'Enter a name' : `At least ${minLength} characters`;
    return { trimmed, dirty, canSubmit: false, hint };
  }
  if (!dirty) return { trimmed, dirty, canSubmit: false, hint: initial ? 'No changes yet' : 'Enter a name' };
  return { trimmed, dirty, canSubmit: true, hint: null };
}

/** Which row a section's add/edit dialog is open for. */
export type NameDialogTarget<T> = { mode: 'add' } | { mode: 'edit'; row: T } | null;

/** Stable key per open dialog so its draft resets for each row (no effect needed). */
export function nameDialogKey<T extends { id: number | string }>(target: NameDialogTarget<T>): string {
  if (!target) return 'closed';
  return target.mode === 'add' ? 'add' : `edit-${target.row.id}`;
}
