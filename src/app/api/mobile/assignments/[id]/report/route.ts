import { plainText } from '@/lib/plainText';
import { NextRequest, NextResponse } from 'next/server';
import { warnBlankRequired } from '@/server/formRules/warn';
import { z } from 'zod';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import {
  OVERTIME_PAIR_MESSAGE,
  hasCompleteOvertimePair,
  toOvertimeColumns,
} from '@/lib/overtime';
import { overtimeShape } from '@/lib/overtimeSchema';
import { accrueIncentiveForJob } from '@/server/incentives';
import { insertMobileBreakdownClaim } from '@/server/recoveries/breakdownClaim';

/**
 * POST /api/mobile/assignments/[id]/report
 *
 * Mobile breakdown/accident report submission against a dispatched
 * breakdown_case (the `[id]` path segment = breakdown_cases.id, sent by the
 * mobile ReportSubmitWorker as `assignmentId`). On success:
 *
 *   1. Creates a breakdown_reports row linked to the case (so the keyed info
 *      and any uploaded photos surface on the web Recoveries card).
 *   2. Updates the case summary + flags recoveryStatus = 'RECOVERED' so the
 *      web card reflects that field work is done (kept OPEN so it stays on the
 *      active recoveries list where the dispatcher expects it).
 *   3. Best-effort completes the matching mobile dispatch row.
 *
 * Wire shape matches the mobile `BreakdownReportRequest` (intentionally a small
 * subset — the rich form fields collapse into summary/notes on the device).
 */
const reportSchema = z.object({
  assignmentId: z.string().min(1).max(100),
  // Stable id minted on the device for idempotent offline replay. The report
  // POST and the photo POSTs queue independently while offline; they share this
  // id so the photos can be reconciled onto the report when it lands.
  clientReportId: z.string().max(100).optional(),
  // Blank allowed: Breakdown Details / Remarks may both be optional by admin rule.
  summary: z.string().max(2000).optional().default(''),
  severity: z.string().max(32).optional(),
  reportedAt: z.string().max(40).optional(),
  photoIds: z.array(z.string().max(100)).optional(),
  meterReading: z.number().int().nullable().optional(),
  // The mobile stuffs the full 27-field form payload here as JSON (the wire
  // `BreakdownReportRequest` is intentionally sparse) — parsed below.
  notes: z.string().max(8000).nullable().optional(),
});

/** Inner rich payload the device serialises into `notes` (lenient — additive). */
const richSchema = z.looseObject({
  callTakenBy: z.string().optional(),
  jobType: z.string().optional(),
  vehicleNo: z.string().nullish(),
  model: z.string().optional(),
  company: z.string().optional(),
  callerName: z.string().optional(),
  callerHp: z.string().optional(),
  location: plainText(500).optional(),
  breakdownDetails: z.string().optional(),
  actionTaken: z.string().nullish(),
  remarks: z.string().optional(),
  needReplacementVehicle: z.boolean().optional(),
  workshop: z.string().nullish(),
  accidentTo: z.string().nullish(),
  towingVendor: z.string().nullish(),
  towPhone: z.string().nullish(),
  regDate: z.string().nullish(),
  activationDate: z.string().nullish(),
  activationTime: z.string().nullish(),
  keyPressRemoteOnly: z.boolean().optional(),
  keyPressManualKeyOnly: z.boolean().optional(),
  cceCustomer: z.boolean().optional(),
  dfsFmp: z.boolean().optional(),
  vep: z.boolean().optional(),
  noReplCndTerminationClause: z.boolean().optional(),
  nextServicingMileage: z.number().nullish(),
  obuInstallBy: z.string().nullish(),
  obuNumber: z.string().nullish(),
  // Overtime — the device sends nulls for unset fields, so the strict check
  // below (not this lenient shape) is what enforces the pair rule.
  overtimeStart: z.string().nullish(),
  overtimeEnd: z.string().nullish(),
  overtimeReason: z.string().nullish(),
});

/**
 * Strict overtime gate. The rich payload above is parsed leniently (a bad
 * field must not silently drop the whole form), so overtime gets its own
 * schema: a malformed clock or half a start/end pair is a 400, not a shrug.
 */
const overtimeSchema = z
  .object(overtimeShape)
  .refine(hasCompleteOvertimePair, {
    message: OVERTIME_PAIR_MESSAGE,
    path: ['overtimeEnd'],
  });

/** Drop nulls so the optional-only overtime schema sees absent, not null. */
function overtimeInput(rich: z.infer<typeof richSchema> | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (rich?.overtimeStart) out.overtimeStart = rich.overtimeStart;
  if (rich?.overtimeEnd) out.overtimeEnd = rich.overtimeEnd;
  if (rich?.overtimeReason) out.overtimeReason = rich.overtimeReason;
  return out;
}

const nonEmpty = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim();
  return t.length > 0 ? t : null;
};
const parseDate = (v: string | null | undefined): Date | null => {
  const t = (v ?? '').trim();
  if (!t) return null;
  const d = new Date(t.length === 10 ? `${t}T00:00:00Z` : t);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Attach any photos previously stored against `clientReportId` but not yet
 * linked to a real report (they arrived before the report on an offline replay,
 * stored by /api/mobile/photos with breakdown_report_id = NULL). Idempotent —
 * only touches still-unattached rows for this client id. Best-effort: a failure
 * here is logged but never bubbles up to fail the report submission.
 */
async function reconcilePendingPhotos(
  clientReportId: string,
  reportId: string,
): Promise<void> {
  try {
    await db.breakdownReportPhoto.updateMany({
      where: { clientReportId, breakdownReportId: null },
      data: { breakdownReportId: reportId },
    });
  } catch (err) {
    console.error('[mobile-assignment-report] photo reconcile failed:', err);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const { id: caseId } = await params;
    if (!caseId) {
      return NextResponse.json({ success: false, error: 'Missing assignment id' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
        { status: 400 },
      );
    }
    const input = parsed.data;

    const breakdownCase = await db.breakdownCase.findUnique({
      where: { id: caseId },
      include: { vehicle: { select: { vehicleNumber: true, model: true } } },
    });
    if (!breakdownCase) {
      return NextResponse.json({ success: false, error: 'Assignment not found' }, { status: 404 });
    }

    // The rich 27-field form payload arrives JSON-encoded in `notes`. Parse it
    // and map real fields onto the report; fall back to the case/vehicle when
    // a field is absent or the JSON can't be parsed.
    let rich: z.infer<typeof richSchema> | null = null;
    if (input.notes) {
      let decoded: unknown;
      try {
        decoded = JSON.parse(input.notes);
      } catch {
        // Legacy clients also sent plain notes. Only malformed JSON keeps
        // the old case-data fallback; a parsed invalid form must not complete.
        decoded = null;
      }
      if (decoded !== null) {
        const richParsed = richSchema.safeParse(decoded);
        if (!richParsed.success) {
          return NextResponse.json({ success: false, error: richParsed.error.issues[0].message }, { status: 400 });
        }
        rich = richParsed.data;
      }
    }

    const breakdownDetails = nonEmpty(rich?.breakdownDetails) ?? input.summary;
    warnBlankRequired('mobile-breakdown-report', {
      callTakenBy: rich?.callTakenBy, jobType: rich?.jobType, model: rich?.model, company: rich?.company,
      location: rich?.location, breakdownDetails, actionTaken: rich?.actionTaken, remarks: rich?.remarks,
      replacementNeeded: rich?.needReplacementVehicle ?? null, workshop: rich?.workshop, towingVendor: rich?.towingVendor,
    }, input.assignmentId);

    const overtimeParsed = overtimeSchema.safeParse(overtimeInput(rich));
    if (!overtimeParsed.success) {
      return NextResponse.json(
        { success: false, error: overtimeParsed.error.issues[0]?.message ?? 'Invalid overtime' },
        { status: 400 },
      );
    }
    const overtime = toOvertimeColumns(overtimeParsed.data);

    // Idempotency — same clientReportId from this user → return the existing
    // report instead of inserting a duplicate (mirrors detailing-reports). This
    // makes an offline queued replay safe to re-POST. We still reconcile any
    // pending photos below so a photo that raced ahead of the report attaches.
    if (input.clientReportId) {
      const existing = await db.breakdownReport.findFirst({
        where: { mobileUserId: user.id, clientReportId: input.clientReportId },
        select: { id: true },
      });
      if (existing) {
        await reconcilePendingPhotos(input.clientReportId, existing.id);
        return NextResponse.json(
          {
            success: true,
            data: {
              id: existing.id,
              assignmentId: caseId,
              status: 'SUBMITTED',
              deduped: true,
              createdAt: new Date().toISOString(),
            },
          },
          { status: 200 },
        );
      }
    }

    // Not a replay (the dedupe above already returned) — so a report this user
    // filed earlier on the same case means their job here is done and the form
    // is closed to them. 409 rather than a silent duplicate; the offline
    // replayer drops a 409'd item instead of retrying it forever.
    const alreadyFiled = await db.breakdownReport.findFirst({
      where: { breakdownCaseId: caseId, mobileUserId: user.id },
      select: { id: true },
    });
    if (alreadyFiled) {
      return NextResponse.json(
        {
          success: false,
          error:
            'You have already submitted a report for this job. Ask the CCE to reopen it before making any changes.',
          code: 'REPORT_ALREADY_SUBMITTED',
        },
        { status: 409 },
      );
    }

    // The filed form always wins over the RECOVERED-press auto-claim: drop the
    // system-generated report row so the real one replaces it (timesheet reads
    // breakdown_reports; without this the day would double-count).
    try {
      const supersedePool = await getPool();
      await supersedePool
        .request()
        .input('case', sql.NVarChar(100), caseId)
        .input('mu', sql.NVarChar(100), user.id)
        .query(`
          DELETE FROM breakdown_reports
          WHERE breakdown_case_id = @case AND mobile_user_id = @mu AND auto_claimed = 1
        `);
    } catch (autoErr) {
      console.error('[mobile-assignment-report] auto-claim supersede failed:', autoErr);
    }

    const report = await db.breakdownReport.create({
      data: {
        breakdownCaseId: caseId,
        mobileUserId: user.id,
        clientReportId: input.clientReportId ?? null,
        callTakenBy: nonEmpty(rich?.callTakenBy) ?? user.email,
        jobType: nonEmpty(rich?.jobType) ?? breakdownCase.incidentType ?? 'BREAKDOWN',
        vehicleNumber: nonEmpty(rich?.vehicleNo) ?? breakdownCase.vehicle.vehicleNumber,
        model: nonEmpty(rich?.model) ?? breakdownCase.vehicle.model ?? '',
        company: nonEmpty(rich?.company) ?? breakdownCase.customerName ?? '',
        callerName: nonEmpty(rich?.callerName) ?? breakdownCase.customerName ?? '—',
        callerPhone: nonEmpty(rich?.callerHp) ?? breakdownCase.customerPhone ?? '—',
        location: nonEmpty(rich?.location) ?? breakdownCase.location ?? '—',
        breakdownDetails,
        actionTaken: nonEmpty(rich?.actionTaken)?.slice(0, 2000) ?? null,
        remarks: nonEmpty(rich?.remarks) ?? '',
        replacementNeeded: rich?.needReplacementVehicle ?? false,
        workshop: nonEmpty(rich?.workshop),
        accidentTo: nonEmpty(rich?.accidentTo),
        towingVendor: nonEmpty(rich?.towingVendor),
        towPhone: nonEmpty(rich?.towPhone),
        regDate: parseDate(rich?.regDate),
        activationDate: parseDate(rich?.activationDate),
        activationTime: nonEmpty(rich?.activationTime),
        keyPressRemoteOnly: rich?.keyPressRemoteOnly ?? false,
        keyPressManualOnly: rich?.keyPressManualKeyOnly ?? false,
        cceCustomer: rich?.cceCustomer ?? false,
        dfsFmp: rich?.dfsFmp ?? false,
        vep: rich?.vep ?? false,
        noReplClause: rich?.noReplCndTerminationClause ?? false,
        nextServicingMileage: rich?.nextServicingMileage ?? null,
        obuInstallBy: nonEmpty(rich?.obuInstallBy),
        obuNumber: nonEmpty(rich?.obuNumber),
        // Requires the add-overtime-columns migration; the fields are omitted
        // entirely when no overtime was declared.
        ...(overtime ?? {}),
      },
      select: { id: true },
    });

    // Attach any photos that were uploaded offline ahead of this report — they
    // landed tagged with the same clientReportId but unattached. Best-effort:
    // a reconcile failure must not fail the report submission.
    if (input.clientReportId) {
      await reconcilePendingPhotos(input.clientReportId, report.id);
    }

    // Reflect the report on the case so the recoveries card updates.
    await db.breakdownCase.update({
      where: { id: caseId },
      data: {
        summary: breakdownDetails.slice(0, 500),
        recoveryStatus: 'RECOVERED',
        ...(nonEmpty(rich?.location) ? { location: rich!.location!.trim() } : {}),
        ...(rich?.towingVendor || rich?.towPhone ? { towRequired: true } : {}),
      },
    });

    // Best-effort: complete the matching mobile dispatch row.
    try {
      const pool = await getPool();
      await pool.request()
        .input('id', sql.NVarChar(100), caseId)
        .input('mu', sql.NVarChar(100), user.id)
        .query(`
          UPDATE fc_mobile_dispatches
          SET status = 'COMPLETED', completed_at = GETDATE()
          WHERE case_type = 'BREAKDOWN' AND case_id = @id
            AND mobile_user_id = @mu AND status = 'DISPATCHED'
        `);
    } catch (flowErr) {
      console.warn('[mobile-assignment-report] dispatch completion failed:', flowErr);
    }

    // SRT claim + incentive accrual — pay parity with the native
    // /api/mobile/breakdown-reports path (this form previously paid nothing).
    // Both best-effort: money side effects must never fail the report.
    try {
      await insertMobileBreakdownClaim({
        breakdownId: caseId,
        mobileUserId: user.id,
        mobileUserEmail: user.email,
        activationDate: parseDate(rich?.activationDate) ?? null,
        activationTime: nonEmpty(rich?.activationTime) ?? null,
        callTakenBy: nonEmpty(rich?.callTakenBy) ?? user.email,
        jobType: nonEmpty(rich?.jobType) ?? breakdownCase.incidentType ?? 'BREAKDOWN',
        location: nonEmpty(rich?.location) ?? breakdownCase.location ?? '—',
        breakdownDetails,
        remarks: nonEmpty(rich?.remarks) ?? '',
        vehicleNumber: nonEmpty(rich?.vehicleNo) ?? breakdownCase.vehicle.vehicleNumber,
        vehicleModel: nonEmpty(rich?.model) ?? breakdownCase.vehicle.model ?? '',
        company: nonEmpty(rich?.company) ?? breakdownCase.customerName ?? '',
        callerName: nonEmpty(rich?.callerName) ?? breakdownCase.customerName ?? '—',
        callerHp: nonEmpty(rich?.callerHp) ?? breakdownCase.customerPhone ?? '—',
        needsReplacement: rich?.needReplacementVehicle ?? false,
        workshop: nonEmpty(rich?.workshop) ?? null,
        accidentTo: nonEmpty(rich?.accidentTo) ?? null,
        towingVendor: nonEmpty(rich?.towingVendor) ?? null,
        towPhone: nonEmpty(rich?.towPhone) ?? null,
      });
    } catch (claimErr) {
      console.error('[mobile-assignment-report] SRT claim insert failed:', claimErr);
    }
    try {
      await accrueIncentiveForJob({
        jobType: 'BREAKDOWN_RESPONSE',
        jobId: caseId,
        completerName: user.fullName || user.email,
        role: 'srt',
        sourceRef: caseId,
      }).catch(() => {});
    } catch {
      // swallow — accrual is non-critical
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          id: report.id,
          assignmentId: caseId,
          status: 'SUBMITTED',
          createdAt: new Date().toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('[mobile-assignment-report] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to submit report' }, { status: 500 });
  }
}
