import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
  'finance',
];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const sid = parseInt(id);
    if (!Number.isFinite(sid) || sid <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    const pool = await getPool();

    const subResult = await pool
      .request()
      .input('id', sql.Int, sid)
      .query(`
        SELECT s.*, j.vehicle_number, j.vehicle_model, j.company, j.address,
               j.job_date, j.detail_id, j.job_pic, j.job_timing,
               j.username, j.contact_number, j.user_email, j.rpl_veh_location,
               j.replacement_vehicle, j.replacement_vehicle_model, j.remarks AS job_remarks,
               t.runner_name, t.runner_phone,
               t.created_at AS token_created_at,
               t.created_by AS token_created_by,
               mu.full_name AS mobile_user_name, mu.email AS mobile_user_email,
               sender.full_name AS sender_name, sender.email AS sender_email,
               approver.full_name AS approver_name, approver.email AS approver_email
        FROM fc_runner_submissions s
        LEFT JOIN fc_detailing_jobs j ON j.id = s.job_id
        LEFT JOIN fc_runner_tokens t ON t.token = s.token
        LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
        LEFT JOIN users sender ON sender.id = t.created_by
        LEFT JOIN users approver ON approver.id = s.approved_by
        WHERE s.id = @id
      `);
    const s = subResult.recordset[0];
    if (!s) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    const photosResult = await pool
      .request()
      .input('id', sql.Int, sid)
      .query<{
        id: number;
        kind: string;
        storage_type: string;
        storage_path: string;
        mime_type: string | null;
        size_bytes: number | null;
      }>(`
        SELECT id, kind, storage_type, storage_path, mime_type, size_bytes
        FROM fc_runner_submission_photos
        WHERE submission_id = @id
        ORDER BY id
      `);

    return NextResponse.json({
      success: true,
      data: {
        id: s.id,
        jobId: s.job_id,
        token: s.token,
        submittedAt: s.submitted_at instanceof Date ? s.submitted_at.toISOString() : s.submitted_at,
        approvalStatus: s.approval_status,
        approvedBy: s.approved_by,
        approvedAt: s.approved_at instanceof Date ? s.approved_at.toISOString() : s.approved_at,
        rejectionReason: s.rejection_reason,
        timeline: {
          linkSentAt: s.token_created_at instanceof Date ? s.token_created_at.toISOString() : s.token_created_at,
          linkSentByName: s.sender_name ?? s.mobile_user_name,
          linkSentByEmail: s.sender_email ?? s.mobile_user_email,
          submittedAt: s.submitted_at instanceof Date ? s.submitted_at.toISOString() : s.submitted_at,
          submittedByEmail: s.ccr_email,
          submittedByRunnerName: s.runner_name ?? s.mobile_user_name,
          approvedAt: s.approved_at instanceof Date ? s.approved_at.toISOString() : s.approved_at,
          approvedByName: s.approver_name,
          approvedByEmail: s.approver_email,
          approvalStatus: s.approval_status,
          rejectionReason: s.rejection_reason,
        },
        startTime: s.start_time,
        endTime: s.end_time,
        numDetails: s.num_details,
        majorClaimTier: s.major_claim_tier,
        majorClaimAmount: s.major_claim_amount != null ? Number(s.major_claim_amount) : null,
        tripAllowanceTotal: s.trip_allowance_total != null ? Number(s.trip_allowance_total) : null,
        obuNumber: s.obu_number,
        mileage: s.mileage,
        // Overtime declared on the mobile form. Undefined until the
        // add-overtime-columns migration runs (the SELECT is s.*).
        overtimeStart: s.overtime_start ?? null,
        overtimeEnd: s.overtime_end ?? null,
        overtimeHours: s.overtime_hours != null ? Number(s.overtime_hours) : null,
        overtimeReason: s.overtime_reason ?? null,
        vehExpenseDeclared: Boolean(s.veh_expense_declared),
        vehExpenseAmount: s.veh_expense_amount != null ? Number(s.veh_expense_amount) : null,
        vehExpenseRemarks: s.veh_expense_remarks,
        rplExpenseDeclared: Boolean(s.rpl_expense_declared),
        rplExpenseAmount: s.rpl_expense_amount != null ? Number(s.rpl_expense_amount) : null,
        rplExpenseRemarks: s.rpl_expense_remarks,
        rplVehLocationFinal: s.rpl_veh_location_final,
        rplCleanliness: s.rpl_cleanliness,
        ccrEmail: s.ccr_email,
        job: {
          vehicleNumber: s.vehicle_number,
          vehicleModel: s.vehicle_model,
          company: s.company,
          address: s.address,
          jobDate: s.job_date,
          detailId: s.detail_id,
          jobPic: s.job_pic,
          jobTiming: s.job_timing,
          username: s.username,
          contactNumber: s.contact_number,
          userEmail: s.user_email,
          rplVehLocation: s.rpl_veh_location,
          replacementVehicle: s.replacement_vehicle,
          replacementVehicleModel: s.replacement_vehicle_model,
          jobRemarks: s.job_remarks,
          runnerName: s.runner_name ?? s.mobile_user_name,
          runnerPhone: s.runner_phone,
        },
        photos: photosResult.recordset.map((p) => ({
          id: p.id,
          kind: p.kind,
          storageType: p.storage_type,
          mimeType: p.mime_type,
          sizeBytes: p.size_bytes,
        })),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
