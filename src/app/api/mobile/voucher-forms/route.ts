import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { createVoucherForm, findTemplate, listVoucherForms } from '@/server/vehicleVoucherForms/store';
import { createVoucherSchema, MAX_FORM_DATA_JSON } from '@/server/vehicleVoucherForms/schemas';
import { getReadPool } from '@/lib/db';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { isPreopenTemplateId } from '@/lib/vehicleVouchers/catalog';
import { hasPreopenQcSchema } from '@/server/preopen/schema';

/**
 * POST /api/mobile/voucher-forms — create a DRAFT voucher.
 * GET  /api/mobile/voucher-forms?jobId= — the caller's own vouchers.
 *
 * Auth: mobile bearer JWT. A CCR only ever sees vouchers they created; the web
 * Command Center reads the job-wide list through /api/voucher-forms.
 * A voucher is only tied to a job the caller is on (the jobs the picker
 * offers come from their own Jobs feed); any other jobId is dropped (logged)
 * and the voucher is created as a manual one.
 */

/**
 * The pre-open template resolves for existing records whatever the flag says,
 * so creation is gated here: off, or with the pre-open schema not yet applied
 * (HARD RULE 4), it answers exactly like an unknown type. The schema probe
 * runs only for the pre-open id with both flags on, so every other path stays
 * free of extra reads.
 */
async function mayCreateVoucherType(voucherType: string): Promise<boolean> {
  if (!isPreopenTemplateId(voucherType)) return true;
  if (!(preopenQcEnabled() && conditionEnabled())) return false;
  return hasPreopenQcSchema(await getReadPool());
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = createVoucherSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    if (!findTemplate(parsed.data.voucherType) || !(await mayCreateVoucherType(parsed.data.voucherType))) {
      return NextResponse.json(
        { success: false, error: `Unknown voucher type: ${parsed.data.voucherType}` },
        { status: 400 },
      );
    }

    if (JSON.stringify(parsed.data.formData).length > MAX_FORM_DATA_JSON) {
      return NextResponse.json({ success: false, error: 'Form data too large' }, { status: 400 });
    }

    // Live-flow safety: a reassigned / closed job must not block the CCR at
    // the vehicle. The voucher is still created, just without the job link,
    // so prefill and conditions treat it as a manual voucher.
    let jobId = parsed.data.jobId ?? null;
    if (jobId) {
      const access = await callerJobAccess(await getReadPool(), jobId, mobileUser);
      if (access !== 'OK') {
        console.warn('[vouchers] job link dropped: caller not on job', { jobId, mobileUserId: mobileUser.id, access });
        jobId = null;
      }
    }

    const form = await createVoucherForm({
      voucherType: parsed.data.voucherType,
      jobId,
      vehicleNumber: parsed.data.vehicleNumber ?? null,
      company: parsed.data.company ?? null,
      formData: parsed.data.formData,
      createdBy: { id: mobileUser.id, name: mobileUser.fullName ?? mobileUser.email },
    });

    return NextResponse.json({ success: true, data: form }, { status: 201 });
  } catch (error) {
    console.error('[voucher-forms POST] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create voucher' },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const jobId = new URL(request.url).searchParams.get('jobId');
    const forms = await listVoucherForms({
      jobId: jobId && jobId.trim() !== '' ? jobId.trim() : null,
      createdByMobileUserId: mobileUser.id,
    });

    return NextResponse.json({ success: true, data: forms });
  } catch (error) {
    console.error('[voucher-forms GET] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load vouchers' },
      { status: 500 },
    );
  }
}
