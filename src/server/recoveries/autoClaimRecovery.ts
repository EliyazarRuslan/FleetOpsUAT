import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { accrueIncentiveForJob } from '@/server/incentives';

/**
 * Auto-claim the SRT recovery incentive when a recovery is marked RECOVERED
 * on mobile — the recovery twin of @/server/detailing/autoClaim.
 *
 * Writes the money trail the SRT report form would:
 *   1. breakdown_reports row (auto_claimed = 1) — feeds the Incentives →
 *      Timesheet grid (the day lights up for the SRT). One per (case, SRT).
 *   2. fc_incentives ledger accrual (BREAKDOWN_RESPONSE, role srt) —
 *      idempotent, one per case.
 *
 * When the SRT later files the REAL report, the report route deletes the auto
 * row first — the filed form always wins.
 *
 * Best-effort contract: callers wrap in try/catch.
 */
export async function autoClaimRecovery(args: {
  caseId: string;
  mobileUserId: string;
  email: string;
  fullName: string | null;
}): Promise<void> {
  const { caseId, mobileUserId } = args;
  const pool = await getPool();

  // A real report already exists for this SRT on this case — nothing to do.
  const existing = await pool
    .request()
    .input('case', sql.NVarChar(100), caseId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<{ id: string; auto_claimed: boolean }>(`
      SELECT TOP 1 id, auto_claimed FROM breakdown_reports
      WHERE breakdown_case_id = @case AND mobile_user_id = @user
    `);
  if (existing.recordset[0]) return; // real or auto — either way the day is claimed

  // Case facts fill the report's NOT NULL columns; '-' where the case has
  // nothing (the real form, when filed, replaces this row wholesale).
  const caseRow = await pool
    .request()
    .input('case', sql.NVarChar(100), caseId)
    .query<{
      summary: string | null;
      location: string | null;
      incident_type: string | null;
      customer_name: string | null;
      customer_phone: string | null;
      vehicle_number: string | null;
      model: string | null;
    }>(`
      SELECT bc.summary, bc.location, bc.incident_type,
             bc.customer_name, bc.customer_phone,
             v.vehicle_number, v.model
      FROM breakdown_cases bc
      LEFT JOIN vehicles v ON v.id = bc.vehicle_id
      WHERE bc.id = @case
    `);
  const c = caseRow.recordset[0];

  await pool
    .request()
    .input('id', sql.NVarChar(100), `brauto_${randomUUID()}`)
    .input('case', sql.NVarChar(100), caseId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('jobType', sql.NVarChar(50), c?.incident_type ?? 'BREAKDOWN')
    .input('veh', sql.NVarChar(50), c?.vehicle_number ?? null)
    .input('model', sql.NVarChar(255), c?.model ?? '-')
    .input('company', sql.NVarChar(255), c?.customer_name ?? '-')
    .input('callerName', sql.NVarChar(255), c?.customer_name ?? '-')
    .input('callerPhone', sql.NVarChar(50), c?.customer_phone ?? '-')
    .input('location', sql.NVarChar(500), c?.location ?? '-')
    .input('details', sql.NVarChar(2000), (c?.summary ?? 'Recovery completed').slice(0, 2000))
    .query(`
      INSERT INTO breakdown_reports (
        id, breakdown_case_id, mobile_user_id,
        activation_date, activation_time,
        call_taken_by, job_type, vehicle_number, model, company,
        caller_name, caller_phone, location, breakdown_details, remarks,
        replacement_needed, auto_claimed, submitted_at, created_at, updated_at
      ) VALUES (
        @id, @case, @user,
        CAST(GETDATE() AS DATE), CONVERT(varchar(5), CAST(GETDATE() AS TIME)),
        'AUTO', @jobType, @veh, @model, @company,
        @callerName, @callerPhone, @location, @details,
        'Auto-claimed on recovery completion (no report form filed yet)',
        0, 1, GETDATE(), GETDATE(), GETDATE()
      )
    `);

  await accrueIncentiveForJob({
    jobType: 'BREAKDOWN_RESPONSE',
    jobId: caseId,
    completerName: args.fullName || args.email,
    role: 'srt',
    sourceRef: caseId,
  }).catch(() => {});
}
