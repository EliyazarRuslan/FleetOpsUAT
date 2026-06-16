import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { recordGeocodedPing } from '@/server/geocode';
import { accrueIncentiveForJob } from '@/server/incentives';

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

/**
 * Insert a PENDING fc_breakdown_submissions row mirroring the mobile-side
 * breakdown report. Idempotent: bails if a submission already exists for the
 * same breakdown_id (uq_bs_breakdown UNIQUE constraint). Mirrors the mobile
 * detailing → fc_runner_submissions auto-flow added in 202605261600.
 */
async function insertMobileBreakdownClaim(args: {
  breakdownId: string;
  mobileUserId: string;
  mobileUserEmail: string;
  activationDate: Date | null;
  activationTime: string | null;
  callTakenBy: string;
  jobType: string;
  location: string;
  breakdownDetails: string;
  remarks: string;
  vehicleNumber: string | null;
  vehicleModel: string;
  company: string;
  callerName: string;
  callerHp: string;
  needsReplacement: boolean;
  workshop: string | null;
  accidentTo: string | null;
  towingVendor: string | null;
  towPhone: string | null;
}): Promise<void> {
  const pool = await getPool();

  // uq_bs_breakdown UNIQUE constraint — skip if a row already exists.
  const dup = await pool
    .request()
    .input('breakdown_id', sql.NVarChar(100), args.breakdownId)
    .query<{ id: number }>(
      'SELECT TOP 1 id FROM fc_breakdown_submissions WHERE breakdown_id = @breakdown_id',
    );
  if (dup.recordset[0]) return;

  await pool
    .request()
    .input('breakdown_id', sql.NVarChar(100), args.breakdownId)
    .input('activation_date', sql.Date, args.activationDate)
    .input('activation_time', sql.VarChar(5), args.activationTime)
    .input('call_taken_by', sql.NVarChar(200), args.callTakenBy)
    .input('job_type', sql.VarChar(20), args.jobType)
    .input('location', sql.NVarChar(500), args.location)
    .input('breakdown_details', sql.NVarChar(2000), args.breakdownDetails)
    .input('remarks', sql.NVarChar(1000), args.remarks)
    .input('vehicle_number', sql.VarChar(50), args.vehicleNumber)
    .input('vehicle_model', sql.NVarChar(200), args.vehicleModel)
    .input('company', sql.NVarChar(255), args.company)
    .input('caller_name', sql.NVarChar(200), args.callerName)
    .input('caller_hp', sql.VarChar(50), args.callerHp)
    .input('needs_replacement', sql.Bit, args.needsReplacement)
    .input('workshop', sql.NVarChar(255), args.workshop)
    .input('accident_to', sql.NVarChar(255), args.accidentTo)
    .input('towing_vendor', sql.NVarChar(255), args.towingVendor)
    .input('tow_phone', sql.VarChar(50), args.towPhone)
    .input('ccr_email', sql.VarChar(255), args.mobileUserEmail)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .query(`
      INSERT INTO fc_breakdown_submissions (
        token, breakdown_id, activation_date, activation_time, call_taken_by,
        job_type, location, breakdown_details, remarks, vehicle_number,
        vehicle_model, company, caller_name, caller_hp, needs_replacement,
        workshop, accident_to, towing_vendor, tow_phone, ccr_email,
        mobile_user_id, source, approval_status
      )
      VALUES (
        NULL, @breakdown_id, @activation_date, @activation_time, @call_taken_by,
        @job_type, @location, @breakdown_details, @remarks, @vehicle_number,
        @vehicle_model, @company, @caller_name, @caller_hp, @needs_replacement,
        @workshop, @accident_to, @towing_vendor, @tow_phone, @ccr_email,
        @mobile_user_id, 'MOBILE', 'PENDING'
      )
    `);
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
    // intentionally do NOT change case status here — the auto-flow block below
    // marks the case RESOLVED + completes the dispatch outside the transaction.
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

    // Auto-geocode the keyed-in breakdown location into fc_location_pings (fire-and-forget).
    if (input.location) void recordGeocodedPing({ text: input.location, vehicle: input.vehicleNumber ?? null, jobId: input.breakdownCaseId ?? null }).catch(() => {});

    // Auto-flow side effects: resolve the case + complete the dispatch, then
    // mirror the report into fc_breakdown_submissions as a PENDING SRT claim
    // so it surfaces under Incentives → SRT Claims for approval. Both blocks
    // are best-effort — failure here MUST NOT roll back the report write.
    if (input.breakdownCaseId) {
      try {
        const pool = await getPool();
        await pool
          .request()
          .input('id', sql.NVarChar(100), input.breakdownCaseId)
          .query(`
            UPDATE breakdown_cases
            SET status = 'RESOLVED', resolved_at = GETDATE()
            WHERE id = @id AND status <> 'RESOLVED'
          `);
        await pool
          .request()
          .input('id', sql.NVarChar(100), input.breakdownCaseId)
          .input('mu', sql.NVarChar(100), user.id)
          .query(`
            UPDATE fc_mobile_dispatches
            SET status = 'COMPLETED', completed_at = GETDATE()
            WHERE case_type = 'BREAKDOWN'
              AND case_id = @id
              AND mobile_user_id = @mu
              AND status = 'DISPATCHED'
          `);
      } catch (flowErr) {
        console.error(
          '[mobile-breakdown-reports] auto-flow case/dispatch update failed:',
          flowErr,
        );
      }

      try {
        await insertMobileBreakdownClaim({
          breakdownId: input.breakdownCaseId,
          mobileUserId: user.id,
          mobileUserEmail: user.email,
          activationDate: activationDate ?? null,
          activationTime: input.activationTime ?? null,
          callTakenBy: input.callTakenBy,
          jobType: input.jobType,
          location: input.location,
          breakdownDetails: input.breakdownDetails,
          remarks: input.remarks,
          vehicleNumber: input.vehicleNumber ?? null,
          vehicleModel: input.model,
          company: input.company,
          callerName: input.callerName,
          callerHp: input.callerPhone,
          needsReplacement: input.replacementNeeded,
          workshop: input.workshop ?? null,
          accidentTo: input.accidentTo ?? null,
          towingVendor: input.towingVendor ?? null,
          towPhone: input.towPhone ?? null,
        });
      } catch (claimErr) {
        console.error(
          '[mobile-breakdown-reports] auto-flow SRT claim insert failed:',
          claimErr,
        );
      }

      // Best-effort incentive accrual for the responding SRT. Never throws, but
      // guard anyway so a failure here can't break the breakdown completion.
      try {
        await accrueIncentiveForJob({
          jobType: 'BREAKDOWN_RESPONSE',
          jobId: input.breakdownCaseId,
          completerName: user.fullName || user.email,
          role: 'srt',
          sourceRef: input.breakdownCaseId,
        }).catch(() => {});
      } catch {
        // swallow — accrual is non-critical
      }
    }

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
