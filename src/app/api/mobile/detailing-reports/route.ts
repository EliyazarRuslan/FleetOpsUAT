import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/detailing-reports
 *
 * Driver-side submission for a detailing job. Mirrors the JotForm "Detailing
 * Sheet" shape — all 19 fields the dispatcher would otherwise paste into the
 * jotform URL. On success:
 *
 *   1. Inserts detailing_reports row keyed by mobile_user + (optional) client_id
 *      for offline-retry idempotency.
 *   2. Marks the corresponding fc_mobile_dispatches row COMPLETED so the card
 *      drops off the driver's queue after they pull-refresh.
 */

const optionalDateString = z
  .string()
  .trim()
  .min(1)
  .optional()
  .transform((v) => (v ? v : undefined));

const reportSchema = z.object({
  // Linkage
  detailingJobId: z.string().max(100).optional(),
  dispatchId: z.string().max(100).optional(),
  clientReportId: z.string().max(100).optional(),

  // Job identification
  detailNo: z.string().max(100).optional(),
  vehicleNumber: z.string().max(50).optional(),
  vehicleModel: z.string().max(255).optional(),
  addressOfDetail: z.string().max(500).optional(),
  purposeOfDetail: z.string().max(255).optional(),
  jobPic: z.string().max(255).optional(),
  replacementVehicle: z.string().max(50).optional(),
  replacementVehicleModel: z.string().max(255).optional(),

  // Timing
  detailDate: optionalDateString,
  startTime: z.string().max(10).optional(),
  timeSlot: z.string().max(20).optional(),

  // People
  reference: z.string().max(255).optional(),
  userName: z.string().max(255).optional(),
  contactNumber: z.string().max(50).optional(),

  // Vehicle metadata
  obuNumber: z.string().max(100).optional(),
  fuelType: z.string().max(50).optional(),
  company: z.string().max(255).optional(),

  // Claim / allowance
  numberOfDetail: z.number().int().min(1).max(20).optional(),
  majorJobClaim: z.string().max(50).optional(), // "12" | "25" | "40" | "12,25" etc.
  totalTripAllowance: z.number().int().min(0).max(10000).optional(),

  // Capture
  signatureUrl: z.string().max(500).optional(),
  remarks: z.string().max(2000).optional(),

  // Photos already uploaded via /api/mobile/photos
  photoUrls: z.array(z.string().max(500)).max(20).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const data = parsed.data;

    // Idempotency — same clientReportId from this user → return existing row.
    if (data.clientReportId) {
      const existing = await db.detailingReport.findFirst({
        where: { mobileUserId: mobileUser.sub, clientReportId: data.clientReportId },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json({ success: true, data: { id: existing.id, deduped: true } });
      }
    }

    const report = await db.detailingReport.create({
      data: {
        detailingJobId: data.detailingJobId,
        mobileUserId: mobileUser.sub,
        clientReportId: data.clientReportId,
        detailNo: data.detailNo,
        vehicleNumber: data.vehicleNumber,
        vehicleModel: data.vehicleModel,
        addressOfDetail: data.addressOfDetail,
        purposeOfDetail: data.purposeOfDetail,
        jobPic: data.jobPic,
        replacementVehicle: data.replacementVehicle,
        replacementVehicleModel: data.replacementVehicleModel,
        detailDate: data.detailDate ? new Date(data.detailDate) : null,
        startTime: data.startTime,
        timeSlot: data.timeSlot,
        reference: data.reference,
        userName: data.userName,
        contactNumber: data.contactNumber,
        obuNumber: data.obuNumber,
        fuelType: data.fuelType,
        company: data.company,
        numberOfDetail: data.numberOfDetail ?? 1,
        majorJobClaim: data.majorJobClaim,
        totalTripAllowance: data.totalTripAllowance,
        signatureUrl: data.signatureUrl,
        remarks: data.remarks,
        photos: data.photoUrls && data.photoUrls.length > 0
          ? {
              create: data.photoUrls.map((url) => ({ url })),
            }
          : undefined,
      },
      select: { id: true },
    });

    // Mark dispatch COMPLETED so the card drops off the driver's queue.
    if (data.detailingJobId) {
      await db.mobileDispatch.updateMany({
        where: {
          caseType: 'DETAILING',
          caseId: data.detailingJobId,
          mobileUserId: mobileUser.sub,
          status: 'DISPATCHED',
        },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      });
    }

    return NextResponse.json({ success: true, data: { id: report.id } });
  } catch (error) {
    console.error('[detailing-reports] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit detailing report' },
      { status: 500 },
    );
  }
}
