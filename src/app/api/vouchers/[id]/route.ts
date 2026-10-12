import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { renderVoucherHtml, voucherCce } from './voucherHtml';

/**
 * CCE code → the roster's full name (fc_cce_users), the same name the
 * Recoveries table shows. Unknown codes and lookup failures keep the code.
 */
async function cceDisplayName(code: string): Promise<string> {
  if (!code) return '';
  try {
    const pool = await getReadPool();
    const res = await pool
      .request()
      .input('code', sql.NVarChar(150), code)
      .query('SELECT TOP 1 full_name FROM fc_cce_users WHERE UPPER(cce) = UPPER(@code) OR full_name = @code');
    const name = (res.recordset[0] as { full_name?: string | null } | undefined)?.full_name?.trim();
    return name || code;
  } catch (err) {
    console.error('[vouchers GET] CCE name lookup failed', err);
    return code;
  }
}

/**
 * GET /api/vouchers/[breakdownCaseId]
 *
 * Printable HTML voucher for customer exchange/recovery, with a Print button.
 * Shows the same CCE as the Recoveries table and no internal record ids.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // Login-only pre-v2; no legacyRoles so legacy mode keeps admitting any
    // authenticated caller while v2 mode requires Vouchers view.
    await requireModuleView(request, 'vouchers');

    const { id } = await params;

    const breakdown = await db.breakdownCase.findUnique({
      where: { id },
      include: {
        vehicle: { select: { vehicleNumber: true, model: true, vehicleType: true, cceOwner: true } },
        reportedByUser: { select: { fullName: true } },
      },
    });

    if (!breakdown) {
      return NextResponse.json({ success: false, error: 'Case not found' }, { status: 404 });
    }

    // Check for active replacement assignment
    const assignment = await db.replacementAssignment.findFirst({
      where: { sourceVehicleId: breakdown.vehicleId, status: { in: ['PLANNED', 'ACTIVE'] } },
      include: { replacementVehicle: { select: { vehicleNumber: true, model: true } } },
    });

    const cce = await cceDisplayName(voucherCce(breakdown.assignedCce, breakdown.vehicle.cceOwner));
    const html = renderVoucherHtml({
      refNo: `VCH-${id.slice(-8).toUpperCase()}`,
      issuedAt: new Date(),
      vehicle: breakdown.vehicle,
      cce,
      severity: breakdown.severity,
      urgency: breakdown.urgency,
      summary: breakdown.summary,
      location: breakdown.location,
      towRequired: breakdown.towRequired,
      towVendor: breakdown.towVendor,
      workshopName: breakdown.workshopName,
      reportedBy: breakdown.reportedByUser?.fullName ?? null,
      reportedAt: breakdown.reportedAt,
      claimType: breakdown.claimType,
      customerName: breakdown.customerName,
      customerPhone: breakdown.customerPhone,
      replacement: assignment
        ? { ...assignment.replacementVehicle, status: assignment.status, notes: assignment.notes }
        : null,
    });

    return new NextResponse(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vouchers GET]', error);
    return NextResponse.json({ success: false, error: 'Voucher generation failed' }, { status: 500 });
  }
}
