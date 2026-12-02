// Workshop & Job Scope pair helpers — shared by the editor, row summaries and
// the assign-to-CCR write-back so every reader tolerates BOTH shapes the
// field can hold: the parsed array from the API and the raw JSON string the
// optimistic cache stores right after a save.

import { checklistCaptionLabels, type ChecklistPhotos } from '@/lib/detailingChecklist';

/** One permanent FAILED record — who was on the visit (if assigned), when
 *  it was ticked, and the CCE's reason. Appended on each tick; never removed. */
export interface WorkshopFailure {
  ccr?: string;
  /** The failed CCR's email — the stable identity for per-CCR visit counts
   *  (claim eligibility); `ccr` is a display-name snapshot. */
  ccrEmail?: string;
  at: string;
  /** The visit's CCR Start (ISO), snapshotted at failure time — the pair's
   *  own startedAt is cleared if the visit is later reassigned. */
  startedAt?: string;
  /** Why the visit failed — the required reason from the FAILED dialog. */
  reason?: string;
}

export interface WorkshopScopePair {
  workshop: string;
  scope: string;
  /** Stable visit number for this pair (1-based) — the NN in the mobile job
   *  number `{jobRef}-NN`. Persisted so it survives the assign write-back
   *  moving the dispatched pair to the top of the array: without it the
   *  numbering was derived from array position and a late-added visit (e.g.
   *  the Ready-To-Return leg) reset to -01. Assigned by {@link withPairSeqs}. */
  seq?: number;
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
  /** CCR tapped Depart for this visit (ISO) — the Early Job on-time check.
   *  Always the server clock. Reset with the other live flags on reassignment. */
  departedAt?: string;
  /** Who tapped Depart. */
  departedBy?: string;
  /** Phone's own tap time (ISO) when Depart was queued offline and replayed. */
  departReportedAt?: string;
  /** When the visit was dispatched to its CCR (ISO) — stamped on assignment. */
  dispatchedAt?: string;
  /** CCR collected the vehicle on this visit (ISO) — mobile Collected button. */
  collectedAt?: string;
  /** Who collected the vehicle. */
  collectedBy?: string;
  /** When the CCR marked this visit done (ISO) — stamped by Completed Job /
   *  report submit. */
  completedAt?: string;
  /** CCR handed the vehicle back on this visit (ISO) — mobile Return button,
   *  only reachable once the job is Ready To Return. */
  returnedAt?: string;
  /** Who returned the vehicle. */
  returnedBy?: string;
  /** Open Rental leg: CCR delivered the vehicle to the customer (ISO) —
   *  mobile Delivered button (photos mandatory). Also sets `completed`. */
  deliveredAt?: string;
  /** Who delivered the vehicle. */
  deliveredBy?: string;
  /** The trip incentive for this visit was auto-claimed (ISO) — stamped when
   *  the CCR's scope-completed / return press generated the automatic claim,
   *  so re-presses and later legs never double-count the visit. */
  incentiveClaimedAt?: string;
  /** Ready-To-Return leg: the CCR declared the replacement STAYS with the
   *  customer on this visit (ISO) — only the customer's vehicle came back, so
   *  the replacement's RETURN dashboard check was not asked. Per visit: the
   *  check is asked again on the visit that actually brings it back. */
  replacementKeptAt?: string | null;
  /** Who declared it. */
  replacementKeptBy?: string | null;
  /** Back-To-Back (2026-12-02): this Returning of Vehicle visit handed the
   *  customer vehicle back and collected the customer's other car instead —
   *  the fc_back_to_back row id. Set by the confirm with returnedAt + kept. */
  backToBackId?: number;
  /** Photos captured on THIS visit (/uploads/ paths) — later visits see
   *  earlier visits' photos read-only on mobile. */
  photos?: string[];
  /** Per-photo capture timestamp (ISO), keyed by URL — stamped when the
   *  photo is attached to the visit. */
  photosAt?: Record<string, string>;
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
      if (rec.ccrEmail) entry.ccrEmail = String(rec.ccrEmail);
      if (rec.startedAt) entry.startedAt = String(rec.startedAt);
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
  const seq = Number(p?.seq);
  if (Number.isInteger(seq) && seq > 0) out.seq = seq;
  if (p?.ccr) out.ccr = String(p.ccr);
  if (p?.ccrEmail) out.ccrEmail = String(p.ccrEmail);
  if (p?.unsuccessful) out.unsuccessful = true;
  if (p?.completed) out.completed = true;
  if (p?.startedAt) out.startedAt = String(p.startedAt);
  if (p?.startedBy) out.startedBy = String(p.startedBy);
  if (p?.departedAt) out.departedAt = String(p.departedAt);
  if (p?.departedBy) out.departedBy = String(p.departedBy);
  if (p?.departReportedAt) out.departReportedAt = String(p.departReportedAt);
  if (p?.dispatchedAt) out.dispatchedAt = String(p.dispatchedAt);
  if (p?.collectedAt) out.collectedAt = String(p.collectedAt);
  if (p?.collectedBy) out.collectedBy = String(p.collectedBy);
  if (p?.completedAt) out.completedAt = String(p.completedAt);
  if (p?.returnedAt) out.returnedAt = String(p.returnedAt);
  if (p?.returnedBy) out.returnedBy = String(p.returnedBy);
  if (p?.incentiveClaimedAt) out.incentiveClaimedAt = String(p.incentiveClaimedAt);
  if (p?.deliveredAt) out.deliveredAt = String(p.deliveredAt);
  if (p?.deliveredBy) out.deliveredBy = String(p.deliveredBy);
  if (p?.replacementKeptAt) out.replacementKeptAt = String(p.replacementKeptAt);
  if (p?.replacementKeptBy) out.replacementKeptBy = String(p.replacementKeptBy);
  const b2b = Number(p?.backToBackId);
  if (Number.isInteger(b2b) && b2b > 0) out.backToBackId = b2b;
  if (Array.isArray(p?.photos)) {
    const photos = (p.photos as unknown[]).filter((u): u is string => typeof u === 'string');
    if (photos.length) out.photos = photos;
  }
  if (p?.photosAt && typeof p.photosAt === 'object' && !Array.isArray(p.photosAt)) {
    const photosAt: Record<string, string> = {};
    for (const [k, v] of Object.entries(p.photosAt as Record<string, unknown>)) {
      if (typeof v === 'string' && v) photosAt[k] = v;
    }
    if (Object.keys(photosAt).length) out.photosAt = photosAt;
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

/** The collect-back leg appended when a job is flagged Ready to Return. */
export const RETURN_VEHICLE_SCOPE = 'Returning of Vehicle';

/** Is this pair the collect-back leg? Scopes are hand-typed, so match
 *  trimmed and case-insensitively. */
export function isReturnVehicleScope(scope: string | null | undefined): boolean {
  return (scope ?? '').trim().toLowerCase() === RETURN_VEHICLE_SCOPE.toLowerCase();
}

/** Two-dot progress readout for one visit: has the CCR started it, and have
 *  they marked it done. Drives the Ready To Return row indicators. */
export interface VisitDotState {
  started: boolean;
  completed: boolean;
}

export function visitDotState(pair: WorkshopScopePair): VisitDotState {
  return {
    started: Boolean(pair.startedAt?.trim()),
    completed: pair.completed === true,
  };
}

/** Highest visit number ever used on the job — the seed for the next pair.
 *  Counts persisted `seq` values only; pairs without one are positional
 *  legacy rows that {@link withPairSeqs} numbers from their index. */
function highestSeq(pairs: readonly { seq?: number }[]): number {
  let max = 0;
  for (const p of pairs) {
    if (Number.isInteger(p.seq) && (p.seq as number) > max) max = p.seq as number;
  }
  return max;
}

/**
 * Give every pair a stable visit number.
 *
 * A pair keeps its persisted `seq`; pairs without one (legacy rows, or a row
 * the CCE just added) are numbered from `max(existing seq) + 1` upward in
 * array order — so a job whose pairs never carried a seq still numbers
 * 1…n by position, exactly as the old index-based numbering did.
 *
 * The numbering MUST NOT come from array position: the assign-to-CCR
 * write-back moves the dispatched pair to the front of the array, which used
 * to renumber a late visit (the Ready-To-Return leg) back to -01.
 */
export function withPairSeqs<T extends { seq?: number }>(
  pairs: readonly T[],
): (T & { seq: number })[] {
  let next = highestSeq(pairs) + 1;
  const taken = new Set<number>();
  return pairs.map((p) => {
    const keep = Number.isInteger(p.seq) && (p.seq as number) > 0 && !taken.has(p.seq as number);
    const seq = keep ? (p.seq as number) : next++;
    taken.add(seq);
    return { ...p, seq };
  });
}

/** Per-photo caption info for the Attachment grid. Mobile photos caption by
 *  visit: which pair (scope) they belong to and when they were captured — `at`
 *  falls back to the pair's completion/start/dispatch stamp for photos
 *  attached before per-photo timestamps existed. Web uploads have no visit, so
 *  they caption by uploader instead (`by` + upload time in `at`). */
export interface PhotoCaption {
  scope: string | null;
  at: string | null;
  /** Uploader's name — set for web uploads, absent for mobile captures. */
  by?: string | null;
  /** Stored MIME type, when known — drives the document tile for PDFs. */
  mimeType?: string | null;
}

/** Build a url → caption map from the job's workshop pairs. */
export function photoCaptionMap(
  raw: WorkshopScopePair[] | string | null | undefined,
): Record<string, PhotoCaption> {
  const out: Record<string, PhotoCaption> = {};
  for (const p of normalizeWorkshopScopes(raw)) {
    const fallbackAt = p.completedAt ?? p.startedAt ?? p.dispatchedAt ?? null;
    const scope = p.scope.trim() || p.workshop.trim() || null;
    for (const url of p.photos ?? []) {
      out[url] = { scope, at: p.photosAt?.[url] ?? fallbackAt };
    }
  }
  return out;
}

/** Overlay Vehicle Checklist tags ("Checklist · Front/Back/OBU") onto a
 *  caption map — the tag wins over the visit caption for tagged URLs. */
export function withChecklistCaptions(
  captions: Record<string, PhotoCaption>,
  checklistPhotos: ChecklistPhotos | undefined,
): Record<string, PhotoCaption> {
  if (!checklistPhotos) return captions;
  const out = { ...captions };
  for (const [url, label] of Object.entries(checklistCaptionLabels(checklistPhotos))) {
    out[url] = { ...out[url], scope: label, at: out[url]?.at ?? null };
  }
  return out;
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
