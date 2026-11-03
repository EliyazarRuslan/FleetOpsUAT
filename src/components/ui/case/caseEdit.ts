/** Field key → value for a case section's editable fields. */
export type CaseValues = Readonly<Record<string, string>>;

/** Fields saved this session: what the source said before, and what was saved. */
export type SavedOverlay = Readonly<Record<string, { from: string; to: string }>>;

/** Keys whose trimmed draft differs from the starting value, with the trimmed value. */
export function draftChanges(initial: CaseValues, draft: CaseValues): CaseValues {
  return Object.fromEntries(
    Object.entries(draft)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([key, value]) => value !== (initial[key] ?? '').trim()),
  );
}

/** Remember saved changes so the read view shows them before the list refetches. */
export function recordSaved(prev: SavedOverlay, initial: CaseValues, changes: CaseValues): SavedOverlay {
  const next = Object.fromEntries(
    Object.entries(changes).map(([key, to]) => [key, { from: initial[key] ?? '', to }] as const),
  );
  return { ...prev, ...next };
}

/**
 * The value to show for a field: the saved value while the source still holds
 * the pre-save value; the source once it has caught up or someone else changed it.
 */
export function savedValue(saved: SavedOverlay, key: string, current: string): string {
  const entry = saved[key];
  if (!entry) return current;
  return current === entry.from ? entry.to : current;
}
