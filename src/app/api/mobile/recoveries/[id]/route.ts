import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/recoveries/[id]
 *
 * Returns a single recovery card with the full breakdown_case detail plus the
 * richer side data the row endpoint doesn't carry (active tow dispatch summary,
 * voucher count, photos, reporter / assigned-CCE display names).
 *
 * Access rule (same as the list endpoint): the case must be visible to the
 * caller — either bc.assigned_to maps to the caller's web user, OR an open
 * fc_mobile_dispatches row exists for (BREAKDOWN, bc.id, caller). 404 when
 * the case exists but the caller can't see it; we deliberately do not leak
 * the distinction from "not found".
 */

interface ActiveTowDispatchDto {
  id: string;
  vendorName: string | null;
  status: string;
  requestedAt: string;
  arrivedAt: string | null;
}

interface RecoveryPhotoDto {
  id: string;
  url: string;
  capturedAt: string;
}

interface RecoveryDetailDto {
  id: string;
  vehicleNumber: string;
  vehicleModel: string;
  vehicleClass: string | null;
  vehiclePlate: string;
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
  appointmentAt: string | null;
  resolvedAt: string | null;
  reportedByName: string | null;
  assignedToName: string | null;
  assignedCce: string | null;
  claimType: string | null;
  recoveryStatus: string | null;
  recoveryTeam: string | null;
  towVendor: string | null;
  onsiteVendor: string | null;
  activeTowDispatch: ActiveTowDispatchDto | null;
  vouchersIssued: number;
  photos: RecoveryPhotoDto[];
}

function toIso(v: Date | string | null | undefined): string | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Missing id' },
        { status: 400 },
      );
    }

    const webUser = await db.user.findUnique({
      where: { email: mobileUser.email },
      select: { id: true },
    });

    const pool = await getReadPool();

    // Single round-trip header query with visibility filter baked in. Mirrors
    // the list endpoint's access rule. We LEFT JOIN reporter/assignee users
    // for display names rather than re-querying.
    const headerReq = pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('mobileUserId', sql.NVarChar(100), mobileUser.id);
    const assignedToClause = webUser ? 'bc.assigned_to = @webUserId OR ' : '';
    if (webUser) headerReq.input('webUserId', sql.Int, webUser.id);

    const headerResult = await headerReq.query(`
      SELECT
        bc.id, bc.status, bc.severity, bc.summary, bc.location,
        bc.incident_type, bc.urgency, bc.tow_required, bc.reported_at,
        bc.appointment_at, bc.resolved_at, bc.customer_name, bc.customer_phone,
        bc.claim_type, bc.recovery_status, bc.recovery_team,
        bc.tow_vendor, bc.onsite_vendor, bc.assigned_cce,
        v.vehicle_number, v.model AS vehicle_model, v.vehicle_class,
        ru.full_name AS reported_by_name,
        au.full_name AS assigned_to_name
      FROM breakdown_cases bc
      LEFT JOIN vehicles v ON v.id = bc.vehicle_id
      LEFT JOIN users ru ON ru.id = bc.reported_by_user_id
      LEFT JOIN users au ON au.id = bc.assigned_to
      WHERE bc.id = @id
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
    `);
    const row = headerResult.recordset[0];
    if (!row) {
      return NextResponse.json(
        { success: false, error: 'Recovery not found' },
        { status: 404 },
      );
    }

    // Active tow dispatch — most recent non-COMPLETED, non-CANCELLED row.
    const towResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT TOP 1
          td.id, td.status, td.requested_at, td.arrived_at,
          tv.name AS vendor_name
        FROM fc_tow_dispatches td
        LEFT JOIN fc_tow_vendors tv ON tv.id = td.vendor_id
        WHERE td.breakdown_id = @id
          AND td.status NOT IN ('CANCELLED', 'COMPLETED')
        ORDER BY td.requested_at DESC
      `);
    const towRow = towResult.recordset[0];

    // Voucher count.
    const voucherResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM fc_vouchers WHERE breakdown_id = @id',
      );
    const vouchersIssued = voucherResult.recordset[0]?.cnt ?? 0;

    // Photos — the canonical photo store for a breakdown is the `photos`
    // table keyed by breakdown_case_id (see Photo model in schema). The
    // BreakdownReport-side table `breakdown_report_photos` is mobile-report
    // photos and isn't case-keyed, so we use `photos` here.
    const photosResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ id: string; filename: string; created_at: Date | string }>(`
        SELECT id, filename, created_at
        FROM photos
        WHERE breakdown_case_id = @id
        ORDER BY created_at ASC
      `);
    const photos: RecoveryPhotoDto[] = photosResult.recordset.map((p) => ({
      id: String(p.id),
      url: p.filename,
      capturedAt: toIso(p.created_at) ?? new Date().toISOString(),
    }));

    const data: RecoveryDetailDto = {
      id: String(row.id),
      vehicleNumber: row.vehicle_number ?? '—',
      vehicleModel: row.vehicle_model ?? '',
      vehicleClass: row.vehicle_class ?? null,
      // Singapore convention: vehicleNumber IS the plate. Exposed as a
      // distinct field so the Android app can label it independently.
      vehiclePlate: row.vehicle_number ?? '',
      customerName: row.customer_name ?? null,
      customerPhone: row.customer_phone ?? null,
      summary: row.summary ?? '',
      location: row.location ?? null,
      incidentType: row.incident_type ?? null,
      urgency: row.urgency ?? null,
      severity: row.severity ?? 'NORMAL',
      status: row.status,
      towRequired: row.tow_required === true || row.tow_required === 1,
      reportedAt: toIso(row.reported_at) ?? new Date().toISOString(),
      appointmentAt: toIso(row.appointment_at),
      resolvedAt: toIso(row.resolved_at),
      reportedByName: row.reported_by_name ?? null,
      assignedToName: row.assigned_to_name ?? null,
      assignedCce: row.assigned_cce ?? null,
      claimType: row.claim_type ?? null,
      recoveryStatus: row.recovery_status ?? null,
      recoveryTeam: row.recovery_team ?? null,
      towVendor: row.tow_vendor ?? null,
      onsiteVendor: row.onsite_vendor ?? null,
      activeTowDispatch: towRow
        ? {
            id: String(towRow.id),
            vendorName: towRow.vendor_name ?? null,
            status: towRow.status,
            requestedAt: toIso(towRow.requested_at) ?? new Date().toISOString(),
            arrivedAt: toIso(towRow.arrived_at),
          }
        : null,
      vouchersIssued,
      photos,
    };

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/recoveries/[id]]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load recovery' },
      { status: 500 },
    );
  }
}
