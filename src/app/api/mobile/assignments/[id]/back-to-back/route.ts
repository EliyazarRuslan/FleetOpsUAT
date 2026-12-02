import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool, sql } from '@/lib/db';
import { backToBackReasonSchema } from '@/lib/backToBack/reasons';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { hasBackToBackTable } from '@/server/backToBack/schema';
import { BACK_TO_BACK_PHOTO_URL } from '@/server/backToBack/ledger';
import { confirmBackToBack, isScopeRefusal, type ConfirmBackToBackInput } from '@/server/backToBack/confirm';
import { runBackToBackAfterCommit } from '@/server/backToBack/afterConfirm';
import { backToBackNotSetUpResponse, backToBackRefusalResponse, BACK_TO_BACK_NOT_SET_UP } from '@/server/backToBack/http';

/**
 * POST /api/mobile/assignments/[id]/back-to-back
 *
 * Confirm a Back-To-Back on the caller's Returning of Vehicle visit
 * (2026-12-02): hand customer car R back, collect the customer's other car B
 * instead, replacement A stays with the customer. One write transaction
 * (src/server/backToBack/confirm.ts) re-checks scope and B's eligibility and
 * writes everything, or nothing. This IS the Return press for the visit — the
 * phone does not call /return after. Trip claim, socket events and audit run
 * after commit, best-effort.
 *
 * 503 BACK_TO_BACK_NOT_SET_UP until scripts/add-back-to-back-table.ts has run;
 * 404 when the caller is not on the job; 403/409 scope refusals (shared body);
 * 422 NOT_ELIGIBLE; 409 BUSY / REQUEST_ID_REUSED. A retry with the same
 * clientRequestId answers 200 with the original ids.
 */
const idSchema = z.string().trim().min(1).max(L.jobId);

const optionalText = (max: number) =>
  z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

const bodySchema = z.object({
  /** Room for typed spaces; the confirm matches B with spaces and case ignored. */
  plate: z.string().trim().min(1).max(30),
  reason: z.unknown(),
  reasonText: z.unknown().optional(),
  remark: optionalText(L.remark),
  photoUrl: z
    .string()
    .max(L.photoUrl)
    .regex(BACK_TO_BACK_PHOTO_URL, 'Photo must be an uploaded file')
    .refine((v) => !v.includes('..'), 'Photo must be an uploaded file')
    .nullish()
    .transform((v) => v ?? null),
  gps: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .nullish()
    .transform((v) => v ?? null),
  clientRequestId: z.string().uuid(),
  // Same optional claim fields as POST …/return.
  majorJobClaim: z.string().max(50).optional(),
  numberOfDetail: z.number().int().min(1).max(99).optional(),
});

type ParsedBody = Omit<ConfirmBackToBackInput, 'jobId' | 'caller'>;

function parseBody(raw: unknown): { ok: true; data: ParsedBody } | { ok: false; error: string } {
  const base = bodySchema.safeParse(raw ?? {});
  if (!base.success) return { ok: false, error: base.error.issues[0]?.message ?? 'Invalid body' };
  const why = backToBackReasonSchema.safeParse({ reason: base.data.reason, reasonText: base.data.reasonText });
  if (!why.success) return { ok: false, error: why.error.issues[0]?.message ?? 'Invalid reason' };
  const { plate, remark, photoUrl, gps, clientRequestId, majorJobClaim, numberOfDetail } = base.data;
  return {
    ok: true,
    data: {
      plate, remark, photoUrl, gps, clientRequestId, ...why.data,
      majorJobClaim: majorJobClaim ?? null,
      numberOfDetail: numberOfDetail ?? null,
    },
  };
}

const badRequest = (error: string) =>
  NextResponse.json({ success: false, code: 'INVALID_BODY', error }, { status: 400 });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const id = idSchema.safeParse((await params).id);
    if (!id.success) return NextResponse.json({ success: false, error: 'Invalid job id' }, { status: 400 });
    const body = parseBody(await request.json().catch(() => null));
    if (!body.ok) return badRequest(body.error);

    const readPool = await getReadPool();
    if (!(await hasBackToBackTable(readPool))) return backToBackNotSetUpResponse();
    const access = await callerJobAccess(readPool, id.data, mobileUser);
    if (access !== 'OK') return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    // Same name the Return press writes into returnedBy / History.
    const nameResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(`SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`);
    const caller: ConfirmBackToBackInput['caller'] = {
      mobileUserId: mobileUser.id,
      email: mobileUser.email,
      fullName: mobileUser.fullName,
      displayName: nameResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email,
    };

    const result = await confirmBackToBack({ jobId: id.data, caller, ...body.data });
    if (!result.ok) {
      if (result.code === BACK_TO_BACK_NOT_SET_UP) return backToBackNotSetUpResponse();
      if (isScopeRefusal(result.code)) return backToBackRefusalResponse(result.code);
      return NextResponse.json({ success: false, code: result.code, error: result.message }, { status: result.status });
    }

    if (!result.replayed) {
      try {
        await runBackToBackAfterCommit(result, caller);
      } catch (afterErr) {
        console.error('[mobile back-to-back] after-commit effects failed:', afterErr);
      }
    }
    return NextResponse.json({ success: true, data: { id: result.id, bJobId: result.bJobId, actualVehicle: result.actualVehicle } });
  } catch (error) {
    console.error('[mobile back-to-back] confirm failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to confirm Back-To-Back' }, { status: 500 });
  }
}
