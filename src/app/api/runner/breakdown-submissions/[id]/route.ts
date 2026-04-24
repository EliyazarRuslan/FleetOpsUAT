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

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toDateIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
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
        SELECT s.*,
               t.runner_name, t.runner_phone,
               t.created_at AS token_created_at,
               t.created_by AS token_created_by,
               sender.full_name AS sender_name, sender.email AS sender_email,
               approver.full_name AS approver_name, approver.email AS approver_email,
               b.severity AS brk_severity, b.urgency AS brk_urgency,
               b.status AS brk_status, b.summary AS brk_summary,
               b.tow_required AS brk_tow_required,
               b.reported_at AS brk_reported_at,
               v.vehicle_number AS brk_vehicle_number,
               v.model AS brk_vehicle_model,
               v.customer_name AS brk_customer_name
        FROM fc_breakdown_submissions s
        LEFT JOIN fc_runner_tokens t ON t.token = s.token
        LEFT JOIN users sender ON sender.id = t.created_by
        LEFT JOIN users approver ON approver.id = s.approved_by
        LEFT JOIN breakdown_cases b ON b.id = s.breakdown_id
        LEFT JOIN vehicles v ON v.id = b.vehicle_id
        WHERE s.id = @id
      `);
    const s = subResult.recordset[0];
    if (!s)
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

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
        WHERE breakdown_submission_id = @id
        ORDER BY id
      `);

    return NextResponse.json({
      success: true,
      data: {
        id: s.id,
        breakdownId: s.breakdown_id,
        token: s.token,
        submittedAt: toIso(s.submitted_at),
        approvalStatus: s.approval_status,
        approvedBy: s.approved_by,
        approvedAt: toIso(s.approved_at),
        rejectionReason: s.rejection_reason,
        timeline: {
          linkSentAt: toIso(s.token_created_at),
          linkSentByName: s.sender_name,
          linkSentByEmail: s.sender_email,
          submittedAt: toIso(s.submitted_at),
          submittedByEmail: s.ccr_email,
          submittedByRunnerName: s.runner_name,
          approvedAt: toIso(s.approved_at),
          approvedByName: s.approver_name,
          approvedByEmail: s.approver_email,
          approvalStatus: s.approval_status,
          rejectionReason: s.rejection_reason,
        },
        activationDate: toDateIso(s.activation_date),
        activationTime: s.activation_time,
        callTakenBy: s.call_taken_by,
        jobType: s.job_type,
        location: s.location,
        breakdownDetails: s.breakdown_details,
        remarks: s.remarks,
        vehicleNumber: s.vehicle_number,
        vehicleModel: s.vehicle_model,
        company: s.company,
        callerName: s.caller_name,
        callerHp: s.caller_hp,
        needsReplacement:
          s.needs_replacement == null ? null : Boolean(s.needs_replacement),
        workshop: s.workshop,
        accidentTo: s.accident_to,
        towingVendor: s.towing_vendor,
        towPhone: s.tow_phone,
        ccrEmail: s.ccr_email,
        breakdown: {
          vehicleNumber: s.brk_vehicle_number,
          vehicleModel: s.brk_vehicle_model,
          company: s.brk_customer_name,
          summary: s.brk_summary,
          severity: s.brk_severity,
          urgency: s.brk_urgency,
          status: s.brk_status,
          towRequired:
            s.brk_tow_required == null ? null : Boolean(s.brk_tow_required),
          reportedAt: toIso(s.brk_reported_at),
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
