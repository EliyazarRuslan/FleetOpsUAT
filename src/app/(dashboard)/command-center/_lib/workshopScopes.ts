// Workshop & Job Scope pair helpers — shared by the editor, row summaries and
// the assign-to-CCR write-back so every reader tolerates BOTH shapes the
// field can hold: the parsed array from the API and the raw JSON string the
// optimistic cache stores right after a save.

export interface WorkshopScopePair {
  workshop: string;
  scope: string;
  /** Assigned CCR/SRT name once this workshop visit has been dispatched. */
  ccr?: string;
  /** CCE/Traffic flagged this visit unsuccessful — CCR won't proceed, vehicle
   *  needs to be returned. Drives the light-yellow row highlight. */
  unsuccessful?: boolean;
  /** CCR who was assigned when the pair was ticked FAILED — the live `ccr` is
   *  cleared on tick so a new CCR can be assigned; this keeps the record for
   *  the Failed History section. */
  failedCcr?: string;
  /** ISO timestamp of the FAILED tick. */
  failedAt?: string;
  /** CCR marked their visit done from mobile ("Completed Job") — drives the
   *  light-green row highlight. Whole-job completion stays a separate step. */
  completed?: boolean;
}

/** Accept array (API) or JSON string (optimistic cache) — always return an array. */
export function normalizeWorkshopScopes(
  raw: WorkshopScopePair[] | string | null | undefined,
): WorkshopScopePair[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((p) => ({
          workshop: String(p?.workshop ?? ''),
          scope: String(p?.scope ?? ''),
          ...(p?.ccr ? { ccr: String(p.ccr) } : {}),
          ...(p?.unsuccessful ? { unsuccessful: true } : {}),
          ...(p?.completed ? { completed: true } : {}),
          ...(p?.failedCcr ? { failedCcr: String(p.failedCcr) } : {}),
          ...(p?.failedAt ? { failedAt: String(p.failedAt) } : {}),
        }));
      }
    } catch {
      // fall through — treat unparsable input as no pairs
    }
  }
  return [];
}

/** Remount signature for WorkshopScopeEditor: changes only when a pair is
 *  added/removed, a CCR assignment (which also reorders) lands, or a CCR
 *  marks their visit completed from mobile — NOT on plain text commits, so
 *  blur-commits don't tear focus away mid-edit. */
export function workshopScopesKey(raw: WorkshopScopePair[] | string | null | undefined): string {
  const pairs = normalizeWorkshopScopes(raw);
  return `${pairs.length}-${pairs.map((p) => `${p.ccr ?? ''}${p.completed ? '✓' : ''}`).join('|')}`;
}
