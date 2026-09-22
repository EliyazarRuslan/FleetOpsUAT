import { getReadPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import type { DetailingExecutor } from './detailingReportStore';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * Post-completion write lock for the mobile detailing form.
 *
 * Once a CCR/SRT has finished a job there are no more edits from mobile — the
 * CCE owns the record from that point. "Finished" has two shapes, mirroring
 * what the assignment card already reports to the device:
 *
 *   - whole-job COMPLETED (`DetailingCard.status`), and
 *   - this CCR's own workshop visits all completed
 *     (`DetailingCard.assignedScopeCompleted`) while the job stays open for
 *     other CCRs.
 *
 * The one way back in is a CCE-approved reopen, which flips the job off
 * COMPLETED but leaves the pairs' `completed` flags alone (they are the
 * planner's per-visit record) — hence the explicit reopened carve-out below.
 */

/** Job row fields the lock is derived from. */
export interface DetailingLockRow {
  status: string | null;
  reopenStatus: string | null;
  reopenRequestedAt: Date | string | null;
  workshopScopes: string | null;
  /** This caller already filed a detailing report against this job. */
  callerFiledReport: boolean;
}

/** Who is asking — matched against the workshop pairs' assignee. */
export interface DetailingLockCaller {
  fullName: string | null;
  email: string | null;
}

export type DetailingLock =
  | { locked: false }
  | { locked: true; reason: string };

/** Match a pair to the caller — email is the stable key, name the legacy
 *  fallback for pairs saved before `ccrEmail` existed (mirrors the same
 *  helper in the mobile assignment routes). */
function pairIsMine(p: WorkshopScopePair, name: string, email: string): boolean {
  const pe = (p.ccrEmail ?? '').trim().toLowerCase();
  return pe
    ? email !== '' && pe === email
    : name !== '' && (p.ccr ?? '').trim().toLowerCase() === name;
}

/**
 * Decide whether the caller may still write to this detailing job.
 *
 * Pure — the DB read lives in {@link getDetailingLock} so the rule itself
 * stays unit-testable.
 */
export function deriveDetailingLock(
  row: DetailingLockRow,
  caller: DetailingLockCaller,
): DetailingLock {
  const status = (row.status ?? '').trim().toUpperCase();

  // A CCE-approved reopen clears reopen_status and moves the job off
  // COMPLETED while keeping the reopen request on record for audit. That
  // combination is the deliberate "editable again" signal — without it the
  // pair-level check below would keep a reopened job locked forever, because
  // approval does not un-complete the visits.
  const reopened =
    status !== 'COMPLETED' &&
    row.reopenRequestedAt != null &&
    (row.reopenStatus ?? '').trim() === '';
  if (reopened) return { locked: false };

  if (status === 'COMPLETED') {
    return {
      locked: true,
      reason:
        'This job is already completed. Ask the CCE to reopen it before making any changes.',
    };
  }

  const name = (caller.fullName ?? '').trim().toLowerCase();
  const email = (caller.email ?? '').trim().toLowerCase();
  const mine = normalizeWorkshopScopes(row.workshopScopes).filter((p) =>
    pairIsMine(p, name, email),
  );
  const mineOutstanding = mine.filter(
    (p) => p.completed !== true && p.unsuccessful !== true,
  );

  // Filing the report closes the visit it was filed for — but the same
  // CCR/SRT can be handed ANOTHER visit on the job afterwards (a later-added
  // scope, or the Ready-To-Return collect-back leg), and that visit must stay
  // writable. Only when no visit of theirs remains open does the filed
  // report seal the form (legacy jobs without pairs have no visits, so a
  // filed report always seals those).
  if (row.callerFiledReport && mineOutstanding.length === 0) {
    return {
      locked: true,
      reason:
        'You have already submitted your report for this job. Ask the CCE to reopen it before making any changes.',
    };
  }

  // READY_RETURN is the collect-back leg: the CCE has flagged the job past
  // working state and the CCR's remaining duty is to file the report (Submit
  // Job on mobile). Their earlier visits already being completed must not lock
  // them out of that, so only the checks above close a job in this state.
  if (status === 'READY_RETURN') return { locked: false };
  // Same rule the assignment card uses for `assignedScopeCompleted`: every
  // visit assigned to this CCR is done. An unsuccessful visit is not done, so
  // it leaves the form open (the CCR still has to return the vehicle).
  if (mine.length > 0 && mine.every((p) => p.completed === true)) {
    return {
      locked: true,
      reason:
        'You have already completed your part of this job. Ask the CCE to reopen it before making any changes.',
    };
  }

  return { locked: false };
}

/**
 * Load the job and derive the caller's write lock. Returns `'NOT_FOUND'` when
 * no such detailing job exists so the caller can 404 as it sees fit.
 */
export async function getDetailingLock(
  jobId: string,
  caller: DetailingLockCaller & { id: string },
  executor?: DetailingExecutor,
): Promise<DetailingLock | 'NOT_FOUND'> {
  if (executor) {
    const result = await executor.request()
      .input('id', sql.NVarChar(100), jobId)
      .input('user', sql.NVarChar(100), caller.id)
      .query<{
        status: string | null; reopenStatus: string | null; reopenRequestedAt: Date | null;
        workshopScopes: string | null; callerFiledReport: boolean;
      }>(`SELECT status, reopen_status AS reopenStatus, reopen_requested_at AS reopenRequestedAt,
        workshop_scopes AS workshopScopes,
        CAST(CASE WHEN EXISTS(SELECT 1 FROM detailing_reports WHERE detailing_job_id=@id AND mobile_user_id=@user AND auto_claimed=0)
          THEN 1 ELSE 0 END AS bit) AS callerFiledReport
        FROM fc_detailing_jobs WHERE id=@id`);
    const row = result.recordset[0];
    return row ? deriveDetailingLock(row, caller) : 'NOT_FOUND';
  }
  const pool = await getReadPool();
  const [result, filedReport] = await Promise.all([
    pool
      .request()
      .input('id', sql.NVarChar(100), jobId)
      .query<{
        status: string | null;
        reopen_status: string | null;
        reopen_requested_at: Date | null;
        workshop_scopes: string | null;
      }>(
        `SELECT TOP 1 status, reopen_status, reopen_requested_at, workshop_scopes
         FROM fc_detailing_jobs WHERE id = @id`,
      ),
    db.detailingReport.findFirst({
      where: { detailingJobId: jobId, mobileUserId: caller.id },
      select: { id: true },
    }),
  ]);
  const row = result.recordset[0];
  if (!row) return 'NOT_FOUND';

  return deriveDetailingLock(
    {
      status: row.status,
      reopenStatus: row.reopen_status,
      reopenRequestedAt: row.reopen_requested_at,
      workshopScopes: row.workshop_scopes,
      callerFiledReport: filedReport != null,
    },
    caller,
  );
}
