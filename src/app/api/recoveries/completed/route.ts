import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import { parseChecklistPhotos } from '@/lib/detailingChecklist';
import type { Role } from '@/types/auth';
import { ensureJobActionsTable } from '@/server/detailing/jobActions';
import {
  CompletedFilterError,
  OUTCOME_APPLY,
  bindCompletedInputs,
  completedRecoveryWhere,
  parseCompletedRecoveryFilters,
  vehicleOutcomeOf,
} from '@/server/recoveries/completedRecoveries';

const READ_ROLES: Role[] = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team', 'cce',
];

/** Folded into vehicle_outcome by vehicleOutcomeOf — never sent as-is. */
const RAW_OUTCOME_COLUMNS = new Set(['outcome_action', 'outcome_destination', 'tow_vendor']);

/**
 * GET /api/recoveries/completed?page&limit&q&from&to
 *
 * Completed recovery/breakdown jobs — planner BREAKDOWN lane (or a CRSR
 * job ref) with status COMPLETED. This is the archive behind Recovery
 * Completed; Job Completed is detailing/servicing only. Joined to the
 * replicated case for the incident summary. from/to (yyyy-mm-dd, inclusive)
 * filter on the completion date.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'recovery-completed', { legacyRoles: READ_ROLES });

    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') ?? '100', 10) || 100));
    const filters = parseCompletedRecoveryFilters(url.searchParams);
    const { where, inputs } = completedRecoveryWhere(filters);

    // The outcome join reads the lazily created action log — make sure it exists.
    await ensureJobActionsTable();
    const pool = await getReadPool();
    const req = bindCompletedInputs(pool.request(), inputs);
    req.input('offset', sql.Int, (page - 1) * limit);
    req.input('limit', sql.Int, limit);

    const [rows, count] = await Promise.all([
      req.query(`
        SELECT j.id, j.detail_id, j.vehicle_number, j.vehicle_model, j.company,
          j.username, j.contact_number, j.address, j.job_pic, j.completed_by,
          j.attended_by, j.job_scope, j.send_to_workshop, j.remarks, j.action_taken,
          j.replacement_vehicle, j.replacement_vehicle_model, j.workshop_scopes,
          j.job_time, j.ret_by, j.back_to_back, j.rpl_veh_location,
          j.user_email, CAST(NULL AS nvarchar(500)) AS veh_repl_remarks,
          j.photo_urls, j.checklist_photos,
          CONVERT(varchar(10), j.job_date, 23) AS job_date,
          j.updated_at AS completed_at,
          bc.summary AS case_summary, bc.location AS case_location,
          bc.recovery_status, bc.tow_vendor,
          oc.outcome_action, oc.outcome_destination, oc.outcome_by, oc.outcome_at
        FROM fc_detailing_jobs j
        LEFT JOIN breakdown_cases bc ON bc.source_detailing_job_id = j.id
        ${OUTCOME_APPLY}
        WHERE ${where}
        ORDER BY j.updated_at DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `),
      bindCompletedInputs(pool.request(), inputs).query(
        `SELECT COUNT(*) AS total FROM fc_detailing_jobs j WHERE ${where}`,
      ),
    ]);

    const total = Number(count.recordset[0]?.total ?? 0);
    return NextResponse.json({
      success: true,
      // photo_urls / checklist_photos are stored as JSON strings — hand the
      // client parsed values so the attachment grid renders them directly.
      // The outcome columns resolve into one vehicle_outcome object (recorded
      // pick, else inferred from the tow vendor); the raw columns stay server-side.
      data: rows.recordset.map((r: Record<string, unknown>) => {
        const row = Object.fromEntries(Object.entries(r).filter(([key]) => !RAW_OUTCOME_COLUMNS.has(key)));
        return {
          ...row,
          ...vehicleOutcomeOf(r),
          photo_urls: parsePhotoUrls(r.photo_urls),
          checklist_photos: parseChecklistPhotos(r.checklist_photos),
        };
      }),
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof CompletedFilterError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    console.error('[recoveries/completed]', error);
    return NextResponse.json({ success: false, error: 'Failed to load completed recoveries' }, { status: 500 });
  }
}
