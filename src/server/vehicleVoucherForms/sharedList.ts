// The other half of a CCR's voucher list (spec 2026-11-16 §11): vouchers a
// different CCR started on a job the caller is on, so the second visit of an
// exchange — or a Close — can be picked up from the list.
//
// The job rule is evaluated in JS (it reads the workshop_scopes JSON). The
// query first narrows to jobs that could be the caller's — their name or
// email appears on the job, or they hold a dispatch for it — so the candidate
// cap is spent on the caller's own jobs, not the whole fleet's; the rule then
// decides exactly. The admin "every
// job" bypass is NOT applied here: an admin can still open any job-linked
// voucher from its job, but their own list stays their own work.
import { getReadPool, sql } from '@/lib/db';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import {
  bindJobAccessCaller, isCallerAssignedToJob, JOB_ACCESS_COLUMNS, type JobAccessCaller, type JobAccessRow,
} from '@/server/mobile/jobAccessRule';
import { mapRow, type VoucherRow } from './voucherRows';

/** How far back another CCR's voucher is still offered. */
export const SHARED_VOUCHER_DAYS = 60;
const CANDIDATES = 300;

/** `%value%` for LIKE … ESCAPE '\', or null when there is nothing to look for. */
function likeOf(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  return v ? `%${v.replace(/[\\%_[]/g, (c) => `\\${c}`)}%` : null;
}

export async function listSharedVoucherForms(who: JobAccessCaller, jobId: string | null): Promise<VehicleVoucherForm[]> {
  try {
    const pool = await getReadPool();
    const req = bindJobAccessCaller(pool.request(), who).input('me', sql.NVarChar(100), who.id);
    req.input('likeName', sql.NVarChar(400), likeOf(who.fullName));
    req.input('likeEmail', sql.NVarChar(400), likeOf(who.email));
    if (jobId) req.input('job_id', sql.NVarChar(100), jobId);
    const result = await req.query<VoucherRow & JobAccessRow>(`
      SELECT TOP ${CANDIDATES} x.*
      FROM (
        SELECT v.*, ${JOB_ACCESS_COLUMNS}
        FROM fc_vehicle_voucher_forms v
        JOIN fc_detailing_jobs j ON j.id COLLATE DATABASE_DEFAULT = v.job_id COLLATE DATABASE_DEFAULT
        WHERE v.job_id IS NOT NULL AND v.created_by_mobile_user <> @me
          AND v.created_at >= DATEADD(DAY, -${SHARED_VOUCHER_DAYS}, GETDATE())
          ${jobId ? 'AND v.job_id = @job_id' : ''}
      ) x
      WHERE x.caller_dispatched = 1
        OR x.workshop_scopes LIKE @likeEmail ESCAPE '\\'
        OR x.workshop_scopes LIKE @likeName ESCAPE '\\'
        OR x.pick_up_by LIKE @likeName ESCAPE '\\'
        OR x.attended_by LIKE @likeName ESCAPE '\\'
        OR x.completed_by LIKE @likeName ESCAPE '\\'
      ORDER BY x.created_at DESC, x.id DESC
    `);
    const asAssignee = { ...who, role: null };
    return result.recordset.filter((row) => isCallerAssignedToJob(row, asAssignee)).map(mapRow);
  } catch (error) {
    // The CCR's own vouchers must still list when this lookup fails.
    console.error('[voucher-forms] shared list failed:', error);
    return [];
  }
}

/** Newest first across both lists, each voucher once, at most `limit`. */
export function mergeVoucherLists(
  own: readonly VehicleVoucherForm[], shared: readonly VehicleVoucherForm[], limit = 100,
): VehicleVoucherForm[] {
  const byId = new Map<number, VehicleVoucherForm>();
  for (const form of [...own, ...shared]) if (!byId.has(form.id)) byId.set(form.id, form);
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
    .slice(0, limit);
}
