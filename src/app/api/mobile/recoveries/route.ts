import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/recoveries
 *
 * Returns the caller's open recoveries. A breakdown is "assigned" to the
 * caller if either:
 *   - breakdown_cases.assigned_to maps (via web user matching this mobile
 *     user's email) to the caller, OR
 *   - an fc_mobile_dispatches row exists for (caseType=BREAKDOWN, caseId=bc.id,
 *     mobileUserId=caller) that is not CANCELLED.
 *
 * Resolved cases are excluded.
 */

interface RecoveryDto {
  id: string;
  vehicleNumber: string;
  vehicleModel: string;
  customerName: string | null;
  customerPhone: string | null;
  summary: string;
  location: string | null;
  incidentType: string | null;
  urgency: string | null;
  severity: string;
  status: string;
  towRequired: boolean;
  reportedAt: string;
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const webUser = await db.user.findUnique({
      where: { email: mobileUser.email },
      select: { id: true },
    });

    const pool = await getReadPool();
    const req = pool.request();
    req.input('mobileUserId', sql.NVarChar(100), mobileUser.id);
    const assignedToClause = webUser ? 'bc.assigned_to = @webUserId OR ' : '';
    if (webUser) req.input('webUserId', sql.Int, webUser.id);

    const result = await req.query(`
      SELECT
        bc.id, bc.status, bc.severity, bc.summary, bc.location,
        bc.incident_type, bc.urgency, bc.tow_required, bc.reported_at,
        bc.customer_name, bc.customer_phone,
        v.vehicle_number, v.model AS vehicle_model
      FROM breakdown_cases bc
      LEFT JOIN vehicles v ON v.id = bc.vehicle_id
      WHERE bc.status <> 'RESOLVED'
        AND (
          ${assignedToClause}
          EXISTS (
            SELECT 1 FROM fc_mobile_dispatches md
            WHERE md.case_type = 'BREAKDOWN'
              AND md.case_id = bc.id
              AND md.mobile_user_id = @mobileUserId
              AND md.status <> 'CANCELLED'
          )
        )
      ORDER BY bc.reported_at DESC
    `);

    const data: RecoveryDto[] = result.recordset.map((r) => ({
      id: String(r.id),
      vehicleNumber: r.vehicle_number ?? '—',
      vehicleModel: r.vehicle_model ?? '',
      customerName: r.customer_name ?? null,
      customerPhone: r.customer_phone ?? null,
      summary: r.summary ?? '',
      location: r.location ?? null,
      incidentType: r.incident_type ?? null,
      urgency: r.urgency ?? null,
      severity: r.severity ?? 'NORMAL',
      status: r.status,
      towRequired: r.tow_required === true || r.tow_required === 1,
      reportedAt:
        r.reported_at instanceof Date
          ? r.reported_at.toISOString()
          : new Date(r.reported_at).toISOString(),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/recoveries]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load recoveries' },
      { status: 500 },
    );
  }
}
