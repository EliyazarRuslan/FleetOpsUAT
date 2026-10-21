// "Is the calling CCR on this job?" — a workshop pair stamped to them (email,
// else name), or they picked up / started / completed it. Read-only routes
// that expose job data to mobile use this; foreign jobs read as 404.
import { sql } from '@/lib/db';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';

type Pool = { request: () => sql.Request };

export interface AssignmentRow {
  workshop_scopes: string | null;
  pick_up_by: string | null;
  attended_by: string | null;
  completed_by: string | null;
}

export interface Caller {
  email: string;
  fullName?: string | null;
}

const names = (v: string | null): string[] =>
  (v ?? '').split(/[,;/]/).map((s) => s.trim().toLowerCase()).filter(Boolean);

export function isCallerAssigned(row: AssignmentRow, who: Caller): boolean {
  const name = (who.fullName ?? '').trim().toLowerCase();
  const email = who.email.trim().toLowerCase();
  if (normalizeWorkshopScopes(row.workshop_scopes).some((p) => pairIsMine(p, name, email))) return true;
  if (!name) return false;
  return [row.pick_up_by, row.attended_by, row.completed_by].some((v) => names(v).includes(name));
}

/** 'NOT_FOUND' for a missing job, 'NOT_ASSIGNED' for someone else's, else 'OK'. */
export async function callerJobAccess(pool: Pool, jobId: string, who: Caller): Promise<'OK' | 'NOT_FOUND' | 'NOT_ASSIGNED'> {
  const res = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<AssignmentRow>(
      'SELECT TOP 1 workshop_scopes, pick_up_by, attended_by, completed_by FROM fc_detailing_jobs WHERE id = @id',
    );
  const row = res.recordset[0];
  if (!row) return 'NOT_FOUND';
  return isCallerAssigned(row, who) ? 'OK' : 'NOT_ASSIGNED';
}
