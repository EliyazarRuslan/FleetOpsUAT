import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import { parseChecklistPhotos } from '@/lib/detailingChecklist';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team', 'cce',
];

/**
 * GET /api/recoveries/completed?page&limit&q
 *
 * Completed recovery/breakdown jobs — planner BREAKDOWN lane (or a CRSR
 * job ref) with status COMPLETED. This is the archive behind Recovery
 * Completed; Job Completed is detailing/servicing only. Joined to the
 * replicated case for the incident summary.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'recovery-completed', { legacyRoles: READ_ROLES });

    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') ?? '100', 10) || 100));
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);

    const pool = await getReadPool();
    const req = pool.request();
    req.input('offset', sql.Int, (page - 1) * limit);
    req.input('limit', sql.Int, limit);

    let searchClause = '';
    if (q) {
      req.input('q', sql.NVarChar(102), `%${q}%`);
      searchClause = `
        AND (
          j.vehicle_number LIKE @q OR j.detail_id LIKE @q OR j.company LIKE @q
          OR j.username LIKE @q OR j.completed_by LIKE @q OR j.job_pic LIKE @q
          OR j.send_to_workshop LIKE @q
        )`;
    }

    const recoveryJob = `(j.time_slot = 'BREAKDOWN' OR j.detail_id LIKE 'CRSR%') AND j.status = 'COMPLETED'`;
    const where = `${recoveryJob}${searchClause}`;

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
          bc.recovery_status
        FROM fc_detailing_jobs j
        LEFT JOIN breakdown_cases bc ON bc.source_detailing_job_id = j.id
        WHERE ${where}
        ORDER BY j.updated_at DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `),
      pool
        .request()
        .input('q', sql.NVarChar(102), q ? `%${q}%` : null)
        .query(`
          SELECT COUNT(*) AS total FROM fc_detailing_jobs j
          WHERE (j.time_slot = 'BREAKDOWN' OR j.detail_id LIKE 'CRSR%') AND j.status = 'COMPLETED'
            ${q ? `AND (
              j.vehicle_number LIKE @q OR j.detail_id LIKE @q OR j.company LIKE @q
              OR j.username LIKE @q OR j.completed_by LIKE @q OR j.job_pic LIKE @q
              OR j.send_to_workshop LIKE @q
            )` : ''}
        `),
    ]);

    const total = Number(count.recordset[0]?.total ?? 0);
    return NextResponse.json({
      success: true,
      // photo_urls / checklist_photos are stored as JSON strings — hand the
      // client parsed values so the attachment grid renders them directly.
      data: rows.recordset.map((r: Record<string, unknown>) => ({
        ...r,
        photo_urls: parsePhotoUrls(r.photo_urls),
        checklist_photos: parseChecklistPhotos(r.checklist_photos),
      })),
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[recoveries/completed]', error);
    return NextResponse.json({ success: false, error: 'Failed to load completed recoveries' }, { status: 500 });
  }
}
