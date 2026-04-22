import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * Optional ISO date string — we accept "YYYY-MM-DD" or full ISO and coerce
 * undefined/empty string to undefined so Zod does not fail on blank fields.
 */
const optionalDateString = z
  .string()
  .trim()
  .min(1)
  .optional()
  .transform((v) => (v ? v : undefined));

const reportSchema = z.object({
  // Idempotency + linkage
  breakdownCaseId: z.string().max(100).optional(),
  clientReportId: z.string().max(100).optional(),

  // Activation
  activationDate: optionalDateString,
  activationTime: z.string().max(10).optional(),
  callTakenBy: z.string().min(1).max(255),
  jobType: z.string().min(1).max(50),

  // Vehicle
  vehicleNumber: z.string().max(50).optional(),
  model: z.string().min(1).max(255),
  company: z.string().min(1).max(255),

  // Caller
  callerName: z.string().min(1).max(255),
  callerPhone: z.string().min(1).max(50),

  // Incident
  location: z.string().min(1).max(500),
  breakdownDetails: z.string().min(1).max(2000),
  remarks: z.string().min(1).max(2000),
  replacementNeeded: z.boolean(),

  // Workshop Info
  workshop: z.string().max(255).optional(),
  accidentTo: z.string().max(255).optional(),
  towingVendor: z.string().max(255).optional(),
  towPhone: z.string().max(50).optional(),
  regDate: optionalDateString,

  // Key handling
  keyPressRemoteOnly: z.boolean().optional(),
  keyPressManualOnly: z.boolean().optional(),

  // Customer status flags
  cceCustomer: z.boolean().optional(),
  dfsFmp: z.boolean().optional(),
  vep: z.boolean().optional(),
  noReplClause: z.boolean().optional(),

  // Servicing
  nextServicingMileage: z.number().int().nonnegative().optional(),
  obuInstallBy: z.string().max(255).optional(),
  obuNumber: z.string().max(100).optional(),

  // Client may include a photos field — photos are uploaded via a separate endpoint.
  // Accept & ignore to avoid validation failures.
  photos: z.unknown().optional(),
});

type ReportInput = z.infer<typeof reportSchema>;

function parseOptionalDate(raw: string | undefined): Date | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return undefined;
  return d;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) {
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
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
        { status: 400 },
      );
    }

    const input: ReportInput = parsed.data;

    // Idempotency: if the client supplied a stable ID and a row already exists
    // for this mobile user, return it instead of inserting a duplicate.
    if (input.clientReportId) {
      const existing = await db.breakdownReport.findFirst({
        where: {
          clientReportId: input.clientReportId,
          mobileUserId: user.id,
        },
        select: { id: true, breakdownCaseId: true },
      });
      if (existing) {
        return NextResponse.json(
          {
            success: true,
            data: {
              id: existing.id,
              breakdownCaseId: existing.breakdownCaseId,
              deduplicated: true,
            },
          },
          { status: 200 },
        );
      }
    }

    const activationDate = parseOptionalDate(input.activationDate);
    const regDate = parseOptionalDate(input.regDate);

    const createData = {
      breakdownCaseId: input.breakdownCaseId ?? null,
      mobileUserId: user.id,
      activationDate: activationDate ?? null,
      activationTime: input.activationTime ?? null,
      callTakenBy: input.callTakenBy,
      jobType: input.jobType,
      vehicleNumber: input.vehicleNumber ?? null,
      model: input.model,
      company: input.company,
      callerName: input.callerName,
      callerPhone: input.callerPhone,
      location: input.location,
      breakdownDetails: input.breakdownDetails,
      remarks: input.remarks,
      replacementNeeded: input.replacementNeeded,
      workshop: input.workshop ?? null,
      accidentTo: input.accidentTo ?? null,
      towingVendor: input.towingVendor ?? null,
      towPhone: input.towPhone ?? null,
      regDate: regDate ?? null,
      keyPressRemoteOnly: input.keyPressRemoteOnly ?? false,
      keyPressManualOnly: input.keyPressManualOnly ?? false,
      cceCustomer: input.cceCustomer ?? false,
      dfsFmp: input.dfsFmp ?? false,
      vep: input.vep ?? false,
      noReplClause: input.noReplClause ?? false,
      nextServicingMileage: input.nextServicingMileage ?? null,
      obuInstallBy: input.obuInstallBy ?? null,
      obuNumber: input.obuNumber ?? null,
      clientReportId: input.clientReportId ?? null,
    };

    // If a breakdown case is linked, update it in the same transaction. We
    // intentionally do NOT change case status — that's handled by the recovery
    // workflow on the web side.
    const created = await db.$transaction(async (tx) => {
      const report = await tx.breakdownReport.create({ data: createData });
      if (input.breakdownCaseId) {
        await tx.breakdownCase.update({
          where: { id: input.breakdownCaseId },
          data: {
            summary: input.breakdownDetails.slice(0, 500),
            location: input.location,
            towRequired: Boolean(input.towingVendor || input.towPhone),
          },
        });
      }
      return report;
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          id: created.id,
          breakdownCaseId: created.breakdownCaseId,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('[mobile-breakdown-reports] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create breakdown report' },
      { status: 500 },
    );
  }
}
