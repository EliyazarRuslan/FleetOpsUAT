// Workshop & Job Scope pair helpers — shared by the editor, row summaries and
// the assign-to-CCR write-back so every reader tolerates BOTH shapes the
// field can hold: the parsed array from the API and the raw JSON string the
// optimistic cache stores right after a save.

/** One permanent FAILED record — who was on the visit (if assigned), when
 *  it was ticked, and the CCE's reason. Appended on each tick; never removed. */
export interface WorkshopFailure {
  ccr?: string;
  at: string;
  /** Why the visit failed — the required reason from the FAILED dialog. */
  reason?: string;
}

export interface WorkshopScopePair {
  workshop: string;
  scope: string;
  /** Assigned CCR/SRT name once this workshop visit has been dispatched. */
  ccr?: string;
  /** Assigned CCR/SRT email — the stable identity key for pair↔mobile-user
   *  matching (display names diverge from the SSO-derived mobile fullName).
   *  Set alongside `ccr` on assignment; cleared whenever `ccr` is cleared. */
  ccrEmail?: string;
  /** CCE/Traffic flagged this visit unsuccessful — CCR won't proceed, vehicle
   *  needs to be returned. CURRENT-state flag: drives the checkbox + the
   *  light-yellow row highlight. Unticking clears it without touching history. */
  unsuccessful?: boolean;
  /** Append-only log of every FAILED tick on this visit — the permanent record
   *  behind the Failed History section. A tick appends an entry (and frees the
   *  live `ccr`); unticking `unsuccessful` never removes from here. */
  failures?: WorkshopFailure[];
  /** CCR marked their visit done from mobile ("Completed Job") — drives the
   *  light-green row highlight. Whole-job completion stays a separate step. */
  completed?: boolean;
  /** CCR pressed Start Job on this visit from mobile (ISO timestamp) — feeds
   *  the CCE progress timeline. Cleared when the pair is reassigned. */
  startedAt?: string;
  /** Who pressed Start on this visit. */
  startedBy?: string;
  /** When the visit was dispatched to its CCR (ISO) — stamped on assignment. */
  dispatchedAt?: string;
  /** When the CCR marked this visit done (ISO) — stamped by Completed Job /
   *  report submit. */
  completedAt?: string;
  /** Photos captured on THIS visit (/uploads/ paths) — later visits see
   *  earlier visits' photos read-only on mobile. */
  photos?: string[];
}

/** Fold a raw pair's failure log — accepts the current `failures` array and
 *  migrates legacy `{failedCcr, failedAt}` rows into a single entry when
 *  `failures` is absent, so existing DB rows keep their record on read. */
function foldFailures(p: Record<string, unknown>): WorkshopFailure[] | undefined {
  const raw = p?.failures;
  if (Array.isArray(raw)) {
    const out = raw.flatMap((f) => {
      if (typeof f !== 'object' || f === null) return [];
      const rec = f as Record<string, unknown>;
      const at = String(rec.at ?? '');
      if (!at) return [];
      const entry: WorkshopFailure = { at };
      if (rec.ccr) entry.ccr = String(rec.ccr);
      if (rec.reason) entry.reason = String(rec.reason);
      return [entry];
    });
    return out.length ? out : undefined;
  }
  if (p?.failedAt) {
    const entry: WorkshopFailure = { at: String(p.failedAt) };
    if (p.failedCcr) entry.ccr = String(p.failedCcr);
    return [entry];
  }
  return undefined;
}

/** Normalize one raw pair into the current shape (also runs the legacy fold). */
function toPair(p: Record<string, unknown>): WorkshopScopePair {
  const out: WorkshopScopePair = {
    workshop: String(p?.workshop ?? ''),
    scope: String(p?.scope ?? ''),
  };
  if (p?.ccr) out.ccr = String(p.ccr);
  if (p?.ccrEmail) out.ccrEmail = String(p.ccrEmail);
  if (p?.unsuccessful) out.unsuccessful = true;
  if (p?.completed) out.completed = true;
  if (p?.startedAt) out.startedAt = String(p.startedAt);
  if (p?.startedBy) out.startedBy = String(p.startedBy);
  if (p?.dispatchedAt) out.dispatchedAt = String(p.dispatchedAt);
  if (p?.completedAt) out.completedAt = String(p.completedAt);
  if (Array.isArray(p?.photos)) {
    const photos = (p.photos as unknown[]).filter((u): u is string => typeof u === 'string');
    if (photos.length) out.photos = photos;
  }
  const failures = foldFailures(p);
  if (failures) out.failures = failures;
  return out;
}

/** Accept array (API) or JSON string (optimistic cache) — always return an
 *  array, with legacy failure records migrated into `failures`. */
export function normalizeWorkshopScopes(
  raw: WorkshopScopePair[] | string | null | undefined,
): WorkshopScopePair[] {
  if (Array.isArray(raw)) return raw.map((p) => toPair(p as unknown as Record<string, unknown>));
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((p) => toPair(p as Record<string, unknown>));
    } catch {
      // fall through — treat unparsable input as no pairs
    }
  }
  return [];
}

/** Remount signature for WorkshopScopeEditor: changes only when a pair is
 *  added/removed, a CCR assignment (which also reorders) lands, or a CCR
 *  marks their visit completed from mobile, or a FAILED tick lands (failure
 *  count grows) — NOT on plain text commits, so blur-commits don't tear focus
 *  away mid-edit. */
export function workshopScopesKey(raw: WorkshopScopePair[] | string | null | undefined): string {
  const pairs = normalizeWorkshopScopes(raw);
  return `${pairs.length}-${pairs.map((p) => `${p.ccr ?? ''}${p.completed ? '✓' : ''}${p.failures?.length ?? 0}`).join('|')}`;
}
