// The Return stamp on a CCR's current visit, shared by POST
// /api/mobile/assignments/[id]/return and the Back-To-Back confirm (which IS
// the Return press for that visit — the phone does not call /return after).
// Pure stamping plus the best-effort MOBILE_RETURNED progress event, so both
// paths write the same pair fields and the same CCR/SRT Progress line.
import { sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';
import { withPairSeqs, type WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

type Executor = { request: () => sql.Request };

export interface VisitCaller {
  /** Trimmed, lower-cased full name ('' when unknown). */
  name: string;
  /** Trimmed, lower-cased login email ('' when unknown). */
  email: string;
}

/** Match a pair to the caller — email is the stable key; name is the legacy
 *  fallback (mirrors mapDetailingRow). */
export function pairIsMine(p: WorkshopScopePair, name: string, email: string): boolean {
  const pe = (p.ccrEmail ?? '').trim().toLowerCase();
  return pe
    ? email !== '' && pe === email
    : name !== '' && (p.ccr ?? '').trim().toLowerCase() === name;
}

export function visitCallerOf(user: { fullName?: string | null; email?: string | null }): VisitCaller {
  return {
    name: (user.fullName ?? '').trim().toLowerCase(),
    email: (user.email ?? '').trim().toLowerCase(),
  };
}

export interface StampReturnOptions {
  /** Display name written to returnedBy / replacementKeptBy. */
  by: string;
  /** Server clock, ISO (UTC) — the pair JSON convention. */
  nowIso: string;
  /** The replacement stays with the customer on this visit. */
  replacementKept: boolean;
  /** Back-To-Back ledger row this return belongs to. */
  backToBackId?: number;
}

export type StampReturnResult =
  /** The caller has no outstanding visit — nothing to stamp (Return is idempotent). */
  | { kind: 'NO_VISIT' }
  /** Returning a vehicle the CCR never collected is a mis-tap. */
  | { kind: 'NOT_COLLECTED' }
  | {
      kind: 'STAMPED';
      /** New pairs array (input untouched); the stamped pair at `index`. */
      pairs: WorkshopScopePair[];
      index: number;
      pair: WorkshopScopePair;
      /** Stable visit number (same numbering as the card's assignedPairSeq). */
      visitSeq: number | null;
      /** First Return of this pair ever: the trip incentive is auto-claimed once. */
      claimVisit: boolean;
      returnedScope: string | null;
    };

/**
 * Stamp returnedAt/By on the caller's current visit — the first pair of theirs
 * not completed, not unsuccessful and not yet returned. `replacementKept`
 * also stamps replacementKeptAt/By; the first Return of a pair also stamps
 * incentiveClaimedAt (once per pair ever).
 */
export function stampVisitReturned(
  pairs: readonly WorkshopScopePair[],
  caller: VisitCaller,
  opts: StampReturnOptions,
): StampReturnResult {
  const index = pairs.findIndex(
    (p) => pairIsMine(p, caller.name, caller.email) && p.completed !== true && p.unsuccessful !== true && !p.returnedAt,
  );
  if (index < 0) return { kind: 'NO_VISIT' };
  const target = pairs[index];
  if (!target.collectedAt) return { kind: 'NOT_COLLECTED' };

  const claimVisit = !target.incentiveClaimedAt;
  const pair: WorkshopScopePair = {
    ...target,
    returnedAt: opts.nowIso,
    returnedBy: opts.by,
    ...(opts.replacementKept ? { replacementKeptAt: opts.nowIso, replacementKeptBy: opts.by } : {}),
    ...(claimVisit ? { incentiveClaimedAt: opts.nowIso } : {}),
    ...(opts.backToBackId != null ? { backToBackId: opts.backToBackId } : {}),
  };
  return {
    kind: 'STAMPED',
    pairs: pairs.map((p, i) => (i === index ? pair : p)),
    index,
    pair,
    visitSeq: withPairSeqs(pairs)[index]?.seq ?? null,
    claimVisit,
    returnedScope: target.scope || target.workshop || null,
  };
}

/**
 * CCE progress timeline event (best-effort) — MOBILE_RETURNED on the job's
 * latest live runner token, plus the runner:update push. Undispatched pool
 * jobs have no token: nothing is written. Never throws.
 */
export async function recordReturnProgressEvent(
  pool: Executor,
  args: { jobId: string; remarks: string; nowIso: string; logTag: string },
): Promise<void> {
  try {
    const tokenResult = await pool
      .request()
      .input('id', sql.VarChar(100), args.jobId)
      .query<{ token: string }>(`
          SELECT TOP 1 token
          FROM fc_runner_tokens
          WHERE job_id = @id AND revoked_at IS NULL
          ORDER BY created_at DESC
        `);
    const token = tokenResult.recordset[0]?.token ?? null;
    if (!token) return;
    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .input('event_type', sql.VarChar(20), 'MOBILE_RETURNED')
      .input('remarks', sql.NVarChar(1000), args.remarks.slice(0, 1000))
      .query(`
            INSERT INTO fc_runner_token_events (
              token, event_type, status, remarks, photo_url, ip, user_agent, created_at
            )
            VALUES (
              @token, @event_type, NULL, @remarks, NULL, NULL, NULL, GETDATE()
            )
          `);
    pushRunnerUpdate({ jobId: args.jobId, token, status: 'DELIVERED', createdAt: args.nowIso });
  } catch (eventErr) {
    console.error(`[${args.logTag}] progress event failed:`, eventErr);
  }
}
