// Who may act on a detailing job from mobile — the same rule the Jobs feed
// uses to show it (src/app/api/mobile/assignments/route.ts):
//   - admins / branch managers: every job
//   - a workshop pair stamped to the caller (email, else legacy name)
//   - the caller picked it up / started it (attended_by) / completed it
//   - an open mobile dispatch to the caller (the job, or a breakdown case
//     replicated from it) while no pair is attributed to anyone yet
//   - recovery lane (BREAKDOWN slot): an active dispatch of its breakdown case
//     to the caller, whoever a pair is stamped to — the SRT working it, the
//     same rule as Start (recoveryStartGate.ts)
// Pure rule + the SELECT fragment that feeds it, so a route can evaluate it
// on the job row it already loads (no extra round trip).
import { sql } from '@/lib/db';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';

export interface JobAccessRow {
  workshop_scopes: string | null;
  pick_up_by: string | null;
  attended_by: string | null;
  completed_by: string | null;
  /** 1 when an open fc_mobile_dispatches row links the caller to the job. */
  caller_dispatched: number | boolean | null;
  /** 1 on a recovery-lane job whose breakdown case is dispatched to the caller (not cancelled / completed). */
  caller_recovery_dispatch?: number | boolean | null;
}

export interface JobAccessCaller {
  id: string;
  email: string;
  fullName?: string | null;
  role?: string | null;
}

const ADMIN_ROLES = new Set(['super_admin', 'branch_manager']);

/**
 * Columns for a query over `fc_detailing_jobs j`. Bind the caller with
 * `bindJobAccessCaller` (parameter `@jobAccessMe`).
 */
export const JOB_ACCESS_COLUMNS = `j.workshop_scopes, j.pick_up_by, j.attended_by, j.completed_by,
  CASE WHEN EXISTS (
    SELECT 1 FROM fc_mobile_dispatches d
    WHERE d.mobile_user_id = @jobAccessMe AND d.status <> 'CANCELLED'
      AND ((d.case_type = 'DETAILING' AND d.case_id = j.id)
        OR (d.case_type IN ('BREAKDOWN', 'ACCIDENT') AND d.case_id IN (
              SELECT bc.id FROM breakdown_cases bc WHERE bc.source_detailing_job_id = j.id)))
  ) THEN 1 ELSE 0 END AS caller_dispatched,
  CASE WHEN LTRIM(RTRIM(ISNULL(j.time_slot, ''))) = 'BREAKDOWN' AND EXISTS (
    SELECT 1 FROM fc_mobile_dispatches d
    INNER JOIN breakdown_cases bc ON bc.id = d.case_id AND bc.source_detailing_job_id = j.id AND bc.status <> 'CANCELLED'
    WHERE d.mobile_user_id = @jobAccessMe AND d.case_type = 'BREAKDOWN'
      AND d.status NOT IN ('CANCELLED', 'COMPLETED')
  ) THEN 1 ELSE 0 END AS caller_recovery_dispatch`;

export function bindJobAccessCaller(req: sql.Request, who: JobAccessCaller): sql.Request {
  return req.input('jobAccessMe', sql.NVarChar(100), String(who.id));
}

const names = (v: string | null): string[] =>
  (v ?? '').split(/[,;/]/).map((s) => s.trim().toLowerCase()).filter(Boolean);

export function isCallerAssignedToJob(row: JobAccessRow, who: JobAccessCaller): boolean {
  if (who.role && ADMIN_ROLES.has(who.role)) return true;
  const name = (who.fullName ?? '').trim().toLowerCase();
  const email = (who.email ?? '').trim().toLowerCase();
  const pairs = normalizeWorkshopScopes(row.workshop_scopes);
  if (pairs.some((p) => pairIsMine(p, name, email))) return true;
  if (name && [row.pick_up_by, row.attended_by, row.completed_by].some((v) => names(v).includes(name))) return true;
  if (Number(row.caller_recovery_dispatch) === 1) return true;
  const anyAttributed = pairs.some((p) => (p.ccr ?? '').trim() !== '' || (p.ccrEmail ?? '').trim() !== '');
  return Number(row.caller_dispatched) === 1 && !anyAttributed;
}
