/** Locally held boolean edits, keyed by a caller-defined id. Never mutated in place. */
export type StagedFlags = Readonly<Record<string, boolean>>;

/**
 * Stage `next` for `key`. When it equals the saved value the entry is dropped,
 * so toggling something back leaves nothing to save. `saved` undefined means
 * "no stored row" — any explicit value then counts as a change.
 */
export function stageFlag(staged: StagedFlags, key: string, next: boolean, saved: boolean | undefined): StagedFlags {
  if (saved !== undefined && next === saved) {
    return Object.fromEntries(Object.entries(staged).filter(([k]) => k !== key));
  }
  return { ...staged, [key]: next };
}

/** Copy of `staged` without `keys` (e.g. the ones that just saved). */
export function withoutKeys(staged: StagedFlags, keys: readonly string[]): StagedFlags {
  const drop = new Set(keys);
  return Object.fromEntries(Object.entries(staged).filter(([k]) => !drop.has(k)));
}
