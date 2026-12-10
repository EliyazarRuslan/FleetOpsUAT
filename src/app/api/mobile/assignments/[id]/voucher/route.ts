import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import { jobMarkingEnabled } from '@/lib/jobMarking/flag';
import { JOB_FORM_KINDS } from '@/lib/jobMarking/jobVoucher';
import { OPEN_VOUCHER_UNSIGNED_CODE, openVoucherUnsignedMessage } from '@/lib/vehicleVouchers/retired';
import { normalisePlate, findOpenForClose, type OpenLink } from '@/server/rentalVouchers/openLink';
import { isCloseLegType } from '@/server/rentalVouchers/closeCreation';
import { closeTwoSectionVoucher } from '@/server/rentalVouchers/closeTwoSection';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { closePlateOf } from '@/server/rentalVouchers/closePlate';
import { checkRateLimit } from '@/lib/rate-limit';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import { ensureJobVoucher, findJobVoucher, JobVoucherBusyError } from '@/server/jobMarking/ensureJobVoucher';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { conditionRequiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { createVoucherSchema, MAX_FORM_DATA_JSON } from '@/server/vehicleVoucherForms/schemas';
import { findTemplate } from '@/server/vehicleVoucherForms/store';

/**
 * GET  /api/mobile/assignments/[id]/voucher?kind=exchange|rental[&leg=open|close[&plate=]] — the job's voucher of that kind of form, or null.
 *   A rental `leg=close` also answers `link` — the Open voucher of the car (the plate, else the job's vehicle) it would follow.
 * POST /api/mobile/assignments/[id]/voucher — find or create it (201 / 200).
 *
 * Job marking opens the job's own voucher from the job card. The job id is
 * the URL's only; a `jobId` in the body is ignored. The caller must be on the
 * job (anything else is 404). Flag off → 404. Pre-open is never started here.
 */
const jobIdSchema = z.string().min(1).max(100);
const kindSchema = z.enum(JOB_FORM_KINDS);
const legSchema = z.enum(['open', 'close']);
const plateSchema = z.string().trim().min(1).max(50);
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

/** What a Close would follow: the typed plate, else the job's vehicle number; none when neither is known. */
async function closeLinkFor(jobId: string, typedPlate: string | null): Promise<OpenLink | null> {
  const typed = plateSchema.safeParse(typedPlate ?? '');
  const plate = typed.success ? typed.data : await jobVehicleNumber(jobId);
  return plate ? findOpenForClose(normalisePlate(plate)) : null;
}

async function jobVehicleNumber(jobId: string): Promise<string | null> {
  const pool = await getReadPool();
  const result = await pool.request().input('jobId', sql.NVarChar(100), jobId)
    .query<{ vehicle_number: string | null }>('SELECT TOP 1 vehicle_number FROM fc_detailing_jobs WHERE id = @jobId');
  return result.recordset[0]?.vehicle_number?.trim() || null;
}

export async function GET(request: NextRequest, { params }: Params): Promise<NextResponse> {
  try {
    const g = await gate(request, params, false);
    if (!g.ok) return g.response;
    const kind = kindSchema.safeParse(request.nextUrl.searchParams.get('kind'));
    if (!kind.success) return fail('kind must be exchange, rental or breakdown', 400);
    const legParam = request.nextUrl.searchParams.get('leg');
    if (legParam === null) {
      return NextResponse.json({ success: true, data: { voucher: await findJobVoucher(g.jobId, kind.data) } });
    }
    const leg = legSchema.safeParse(legParam);
    if (!leg.success || kind.data !== 'rental') return fail('leg must be open or close, for a rental', 400);
    const voucher = await findJobVoucher(g.jobId, kind.data, leg.data);
    if (leg.data !== 'close') return NextResponse.json({ success: true, data: { voucher } });
    const link = await closeLinkFor(g.jobId, request.nextUrl.searchParams.get('plate'));
    return NextResponse.json({ success: true, data: { voucher, ...(link ? { link } : {}) } });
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
    // A Close is about the car coming back, kept in the shared shape: the job's
    // own vehicle number as it is, any other plate must be a real one (R2).
    const closePlate = isCloseLegType(voucherType) ? closePlateOf(vehicleNumber, await jobVehicleNumber(g.jobId)) : null;
    if (closePlate && !closePlate.ok) return fail(closePlate.error, 400);
    const needsCondition = template.sections.some((section) => section.condition);
    if (needsCondition && (!conditionEnabled() || !(await hasVehicleConditionSchema(await getReadPool())))) {
      return conditionRequiredResponse();
    }

    const result = await ensureJobVoucher({
      jobId: g.jobId,
      voucherType: template.id,
      vehicleNumber: closePlate?.ok ? closePlate.plate : vehicleNumber ?? null,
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
    if ('openUnsigned' in result) {
      const { voucherNo } = result.openUnsigned;
      return NextResponse.json(
        {
          success: false,
          error: openVoucherUnsignedMessage(voucherNo, normalisePlate(vehicleNumber ?? '')),
          code: OPEN_VOUCHER_UNSIGNED_CODE,
          openVoucherNo: voucherNo,
        },
        { status: 409 },
      );
    }
    const { voucher, created, link } = result;
    // A Close that follows an old two-section Open finalises that voucher ("Closed on …"); never fails the create.
    if (created && link?.kind === 'signed' && link.twoSection) {
      try {
        await closeTwoSectionVoucher(link.voucherId, voucher.voucherNo, { id: g.user.id, name: g.user.fullName ?? g.user.email });
      } catch (error) {
        console.error(`[job-voucher POST] closing old voucher ${link.voucherNo} on ${voucher.voucherNo} failed:`, error);
      }
    }
    return NextResponse.json({ success: true, data: { voucher, created } }, { status: created ? 201 : 200 });
  } catch (error) {
    if (error instanceof JobVoucherBusyError) return fail('Busy — try again in a moment', 503, 'BUSY');
    console.error('[job-voucher POST] failed:', error);
    return fail('Failed to open voucher', 500);
  }
}
