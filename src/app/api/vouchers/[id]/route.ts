import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { db } from '@/server/db';

import { TENANT } from '@/lib/tenant';
/**
 * GET /api/vouchers/[breakdownCaseId]
 *
 * Generates a printable HTML voucher for customer exchange/recovery.
 * Open in browser and Cmd+P to print or save as PDF.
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

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-SG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Singapore' });
    const timeStr = now.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Singapore' });
    const refNo = `VCH-${id.slice(-8).toUpperCase()}`;

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Vehicle Exchange Voucher — ${refNo}</title>
<style>
  @page { size: A4; margin: 20mm; }
  body { font-family: 'Segoe UI', system-ui, sans-serif; color: #1a1a2e; margin: 0; padding: 40px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1a1a2e; padding-bottom: 16px; margin-bottom: 24px; }
  .logo { font-size: 20px; font-weight: 700; }
  .logo small { display: block; font-size: 11px; color: #666; font-weight: 400; margin-top: 4px; }
  .ref { text-align: right; }
  .ref p { margin: 0; font-size: 12px; color: #666; }
  .ref .num { font-size: 16px; font-weight: 700; color: #1a1a2e; }
  h2 { font-size: 18px; margin: 24px 0 12px; color: #1a1a2e; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #666; padding: 6px 0; border-bottom: 1px solid #e5e7eb; }
  td { padding: 8px 0; font-size: 14px; border-bottom: 1px solid #f3f4f6; }
  td.val { font-weight: 600; }
  .badge { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 600; }
  .badge-red { background: #fee2e2; color: #dc2626; }
  .badge-amber { background: #fef3c7; color: #d97706; }
  .badge-green { background: #dcfce7; color: #16a34a; }
  .sig-row { display: flex; gap: 40px; margin-top: 48px; }
  .sig-block { flex: 1; }
  .sig-line { border-top: 1px solid #1a1a2e; margin-top: 60px; padding-top: 8px; font-size: 12px; color: #666; }
  .footer { margin-top: 40px; text-align: center; font-size: 10px; color: #999; border-top: 1px solid #e5e7eb; padding-top: 12px; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
  <div class="header">
    <div class="logo">
      ${TENANT.tradingName}
      <small>FleetOps Command Center</small>
    </div>
    <div class="ref">
      <p class="num">${refNo}</p>
      <p>${dateStr} ${timeStr}</p>
    </div>
  </div>

  <h1 style="font-size:22px;margin:0 0 24px;">Vehicle Exchange / Recovery Voucher</h1>

  <h2>Breakdown Details</h2>
  <table>
    <tr><th style="width:180px">Field</th><th>Details</th></tr>
    <tr><td>Vehicle</td><td class="val">${breakdown.vehicle.vehicleNumber}</td></tr>
    <tr><td>Model</td><td>${breakdown.vehicle.model}</td></tr>
    <tr><td>Type</td><td>${breakdown.vehicle.vehicleType ?? '—'}</td></tr>
    <tr><td>CCE</td><td>${breakdown.vehicle.cceOwner ?? '—'}</td></tr>
    <tr><td>Severity</td><td><span class="badge ${breakdown.severity === 'CRITICAL' ? 'badge-red' : breakdown.severity === 'HIGH' ? 'badge-amber' : 'badge-green'}">${breakdown.severity}</span></td></tr>
    <tr><td>Issue</td><td class="val">${breakdown.summary}</td></tr>
    <tr><td>Location</td><td>${breakdown.location ?? '—'}</td></tr>
    <tr><td>Tow Required</td><td>${breakdown.towRequired ? 'Yes' : 'No'}</td></tr>
    ${breakdown.towVendor ? `<tr><td>Tow Vendor</td><td>${breakdown.towVendor}</td></tr>` : ''}
    ${breakdown.workshopName ? `<tr><td>Workshop</td><td>${breakdown.workshopName}</td></tr>` : ''}
    <tr><td>Reported By</td><td>${breakdown.reportedByUser?.fullName ?? '—'}</td></tr>
    <tr><td>Reported At</td><td>${breakdown.reportedAt.toLocaleString('en-SG', { timeZone: 'Asia/Singapore' })}</td></tr>
    ${breakdown.claimType ? `<tr><td>Claim Type</td><td>${breakdown.claimType.replace('_', ' ')}</td></tr>` : ''}
  </table>

  ${breakdown.customerName ? `
  <h2>Customer Information</h2>
  <table>
    <tr><td style="width:180px">Name</td><td class="val">${breakdown.customerName}</td></tr>
    ${breakdown.customerPhone ? `<tr><td>Phone</td><td>${breakdown.customerPhone}</td></tr>` : ''}
  </table>
  ` : ''}

  ${assignment ? `
  <h2>Replacement Vehicle</h2>
  <table>
    <tr><td style="width:180px">Replacement</td><td class="val">${assignment.replacementVehicle.vehicleNumber}</td></tr>
    <tr><td>Model</td><td>${assignment.replacementVehicle.model}</td></tr>
    <tr><td>Status</td><td><span class="badge badge-amber">${assignment.status}</span></td></tr>
    ${assignment.notes ? `<tr><td>Notes</td><td>${assignment.notes}</td></tr>` : ''}
  </table>
  ` : ''}

  <div class="sig-row">
    <div class="sig-block">
      <div class="sig-line">Customer Signature</div>
    </div>
    <div class="sig-block">
      <div class="sig-line">CCE / Coordinator Signature</div>
    </div>
  </div>

  <div class="footer">
    This voucher was generated by FleetOps Command Center on ${dateStr} at ${timeStr}.<br/>
    Reference: ${refNo} &middot; Case: ${id}
  </div>
</body>
</html>`;

    return new NextResponse(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Voucher generation failed' }, { status: 500 });
  }
}
