import { escapeHtml } from '@/lib/escapeHtml';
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
<title>Vehicle Exchange Voucher — ${escapeHtml(refNo)}</title>
<link rel="stylesheet" href="/voucher-print.css">
</head>
<body>
  <div class="header">
    <div class="logo">
      ${escapeHtml(TENANT.tradingName)}
      <small>FleetOps Command Center</small>
    </div>
    <div class="ref">
      <p class="num">${escapeHtml(refNo)}</p>
      <p>${escapeHtml(dateStr)} ${escapeHtml(timeStr)}</p>
    </div>
  </div>

  <h1 class="voucher-title">Vehicle Exchange / Recovery Voucher</h1>

  <h2>Breakdown Details</h2>
  <table>
    <tr><th class="field-column">Field</th><th>Details</th></tr>
    <tr><td>Vehicle</td><td class="val">${escapeHtml(breakdown.vehicle.vehicleNumber)}</td></tr>
    <tr><td>Model</td><td>${escapeHtml(breakdown.vehicle.model)}</td></tr>
    <tr><td>Type</td><td>${escapeHtml(breakdown.vehicle.vehicleType ?? '—')}</td></tr>
    <tr><td>CCE</td><td>${escapeHtml(breakdown.vehicle.cceOwner ?? '—')}</td></tr>
    <tr><td>Severity</td><td><span class="badge ${breakdown.severity === 'CRITICAL' ? 'badge-red' : breakdown.severity === 'HIGH' ? 'badge-amber' : 'badge-green'}">${escapeHtml(breakdown.severity)}</span></td></tr>
    <tr><td>Issue</td><td class="val">${escapeHtml(breakdown.summary)}</td></tr>
    <tr><td>Location</td><td>${escapeHtml(breakdown.location ?? '—')}</td></tr>
    <tr><td>Tow Required</td><td>${breakdown.towRequired ? 'Yes' : 'No'}</td></tr>
    ${breakdown.towVendor ? `<tr><td>Tow Vendor</td><td>${escapeHtml(breakdown.towVendor)}</td></tr>` : ''}
    ${breakdown.workshopName ? `<tr><td>Workshop</td><td>${escapeHtml(breakdown.workshopName)}</td></tr>` : ''}
    <tr><td>Reported By</td><td>${escapeHtml(breakdown.reportedByUser?.fullName ?? '—')}</td></tr>
    <tr><td>Reported At</td><td>${escapeHtml(breakdown.reportedAt.toLocaleString('en-SG', { timeZone: 'Asia/Singapore' }))}</td></tr>
    ${breakdown.claimType ? `<tr><td>Claim Type</td><td>${escapeHtml(breakdown.claimType.replace('_', ' '))}</td></tr>` : ''}
  </table>

  ${breakdown.customerName ? `
  <h2>Customer Information</h2>
  <table>
    <tr><td class="field-column">Name</td><td class="val">${escapeHtml(breakdown.customerName)}</td></tr>
    ${breakdown.customerPhone ? `<tr><td>Phone</td><td>${escapeHtml(breakdown.customerPhone)}</td></tr>` : ''}
  </table>
  ` : ''}

  ${assignment ? `
  <h2>Replacement Vehicle</h2>
  <table>
    <tr><td class="field-column">Replacement</td><td class="val">${escapeHtml(assignment.replacementVehicle.vehicleNumber)}</td></tr>
    <tr><td>Model</td><td>${escapeHtml(assignment.replacementVehicle.model)}</td></tr>
    <tr><td>Status</td><td><span class="badge badge-amber">${escapeHtml(assignment.status)}</span></td></tr>
    ${assignment.notes ? `<tr><td>Notes</td><td>${escapeHtml(assignment.notes)}</td></tr>` : ''}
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
    This voucher was generated by FleetOps Command Center on ${escapeHtml(dateStr)} at ${escapeHtml(timeStr)}.<br/>
    Reference: ${escapeHtml(refNo)} &middot; Case: ${escapeHtml(id)}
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
