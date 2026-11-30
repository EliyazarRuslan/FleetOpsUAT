import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReadPool } from '@/lib/db';
import { jobMarkingEnabled } from '@/lib/jobMarking/flag';
import { JOB_FORM_KINDS } from '@/lib/jobMarking/jobVoucher';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { ensureJobVoucher, findJobVoucher, JobVoucherBusyError } from '@/server/jobMarking/ensureJobVoucher';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { conditionRequiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { createVoucherSchema, MAX_FORM_DATA_JSON } from '@/server/vehicleVoucherForms/schemas';
import { findTemplate } from '@/server/vehicleVoucherForms/store';

/** The pre-open check's form id. Never started from a job, even where that form exists. */
const PREOPEN_VOUCHER_TYPE = 'pre-open-check';

/**
 * GET  /api/mobile/assignments/[id]/voucher?kind=exchange|rental — the job's voucher of that kind of form, or null.
 * POST /api/mobile/assignments/[id]/voucher — find or create it (201 / 200).
 *
 * Job marking opens the job's own voucher from the job card. The job id is
 * the URL's only; a `jobId` in the body is ignored. The caller must be on the
 * job (anything else is 404). Flag off → 404. Pre-open is never started here.
 */
const jobIdSchema = z.string().min(1).max(100);
const kindSchema = z.enum(JOB_FORM_KINDS);
const bodySchema = createVoucherSchema.omit({ jobId: true });
const POST_LIMIT = { max: 30, windowMs: 15 * 60 * 1000 } as const;

type Params = { params: Promise<{ id: string }> };
const fail = (error: string, status: number, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

type Gate =
  | { ok: true; jobId: string; user: NonNullable<Awaited<ReturnType<typeof getMobileUserFromRequest>>> }
  | { ok: false; response: NextResponse };

async function gate(request: NextRequest, params: Params['params'], rateLimit: boolean): Promise<Gate> {
  if (!jobMarkingEnabled()) return { ok: false, response: fail('Not found', 404) };
  const user = await getMobileUserFromRequest(request);
  if (!user) return { ok: false, response: fail('Unauthorized', 401) };
  if (rateLimit) {
    const limit = await checkRateLimit(`mobile-job-voucher:${user.id}`, POST_LIMIT);
    if (!limit.allowed) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: 'Too many requests — wait a moment and try again' },
          { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.resetIn / 1000)) } },
        ),
      };
    }
  }
  const id = jobIdSchema.safeParse((await params).id);
  if (!id.success) return { ok: false, response: fail('Invalid job id', 400) };
  if ((await callerJobAccess(await getReadPool(), id.data, user)) !== 'OK') {
    return { ok: false, response: fail('Job not found', 404) };
  }
  return { ok: true, jobId: id.data, user };
}

export async function GET(request: NextRequest, { params }: Params): Promise<NextResponse> {
  try {
    const g = await gate(request, params, false);
    if (!g.ok) return g.response;
    const kind = kindSchema.safeParse(request.nextUrl.searchParams.get('kind'));
    if (!kind.success) return fail('kind must be exchange, rental or breakdown', 400);
    const voucher = await findJobVoucher(g.jobId, kind.data);
    return NextResponse.json({ success: true, data: { voucher } });
  } catch (error) {
    console.error('[job-voucher GET] failed:', error);
    return fail('Failed to load voucher', 500);
  }
}

export async function POST(request: NextRequest, { params }: Params): Promise<NextResponse> {
  try {
    const g = await gate(request, params, true);
    if (!g.ok) return g.response;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0].message, 400);
    const { voucherType, vehicleNumber, company, formData } = parsed.data;

    const template = findTemplate(voucherType);
    if (!template || voucherType === PREOPEN_VOUCHER_TYPE) {
      return fail(`Unknown voucher type: ${voucherType}`, 400);
    }
    if (JSON.stringify(formData).length > MAX_FORM_DATA_JSON) return fail('Form data too large', 400);
    // A form with a damage drawing needs vehicle condition switched on; the
    // Service Breakdown Form has none.
    const needsCondition = template.sections.some((section) => section.condition);
    if (needsCondition && (!conditionEnabled() || !(await hasVehicleConditionSchema(await getReadPool())))) {
      return conditionRequiredResponse();
    }

    const result = await ensureJobVoucher({
      jobId: g.jobId,
      voucherType: template.id,
      vehicleNumber: vehicleNumber ?? null,
      company: company ?? null,
      formData,
      createdBy: { id: g.user.id, name: g.user.fullName ?? g.user.email },
    });
    if ('conflict' in result) {
      return NextResponse.json(
        {
          success: false,
          error:
            result.conflict.reason === 'marked'
              ? `A ${result.conflict.title} with damage marks is already on this job.`
              : `A signed ${result.conflict.title} is already on this job.`,
          code: 'OTHER_FORM_SIGNED',
          signedKind: result.conflict.signedKind,
        },
        { status: 409 },
      );
    }
    const { voucher, created } = result;
    return NextResponse.json({ success: true, data: { voucher, created } }, { status: created ? 201 : 200 });
  } catch (error) {
    if (error instanceof JobVoucherBusyError) return fail('Busy — try again in a moment', 503, 'BUSY');
    console.error('[job-voucher POST] failed:', error);
    return fail('Failed to open voucher', 500);
  }
}
