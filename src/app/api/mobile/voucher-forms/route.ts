import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { createVoucherForm, findTemplate, listVoucherForms } from '@/server/vehicleVoucherForms/store';
import { createVoucherSchema, MAX_FORM_DATA_JSON } from '@/server/vehicleVoucherForms/schemas';
import { JOB_ONLY_VOUCHER_TYPES } from '@/lib/vehicleVouchers/types';
import { getReadPool } from '@/lib/db';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { withJobFacts } from '@/server/vehicleVoucherForms/jobFill';
import { listSharedVoucherForms, mergeVoucherLists } from '@/server/vehicleVoucherForms/sharedList';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { conditionRequiredResponse } from '@/server/vehicleVoucherForms/oldForms';

/**
 * POST /api/mobile/voucher-forms — create a DRAFT voucher.
 * GET  /api/mobile/voucher-forms?jobId= — the caller's vouchers: the ones they
 *   started, plus the ones another CCR started on a job they are on (§11).
 *
 * Auth: mobile bearer JWT. A CCR sees a voucher they created or one on a job
 * they are on (vehicleVoucherForms/access.ts); the web Command Center reads
 * the job-wide list through /api/voucher-forms.
 * A voucher is only tied to a job the caller is on (the jobs the picker
 * offers come from their own Jobs feed); any other jobId is dropped (logged)
 * and the voucher is created as a manual one.
 * The forms take readings and damage from vehicle condition, so creating one
 * while it is off (or not migrated) is 409 CONDITION_REQUIRED.
 */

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

    if (!findTemplate(parsed.data.voucherType)) {
      return NextResponse.json(
        { success: false, error: `Unknown voucher type: ${parsed.data.voucherType}` },
        { status: 400 },
      );
    }

    if ((JOB_ONLY_VOUCHER_TYPES as readonly string[]).includes(parsed.data.voucherType)) {
      return NextResponse.json(
        { success: false, error: 'Open the Service Breakdown Form from its recovery job.' },
        { status: 400 },
      );
    }

    if (JSON.stringify(parsed.data.formData).length > MAX_FORM_DATA_JSON) {
      return NextResponse.json({ success: false, error: 'Form data too large' }, { status: 400 });
    }

    if (!conditionEnabled() || !(await hasVehicleConditionSchema(await getReadPool()))) {
      return conditionRequiredResponse();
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
    const template = findTemplate(parsed.data.voucherType);
    const formData = jobId && template
      ? await withJobFacts(await getReadPool(), template, jobId, parsed.data.formData)
      : parsed.data.formData;

    const form = await createVoucherForm({
      voucherType: parsed.data.voucherType,
      jobId,
      vehicleNumber: parsed.data.vehicleNumber ?? null,
      company: parsed.data.company ?? null,
      formData,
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

    const raw = new URL(request.url).searchParams.get('jobId');
    const jobId = raw && raw.trim() !== '' ? raw.trim() : null;
    const [own, shared] = await Promise.all([
      listVoucherForms({ jobId, createdByMobileUserId: mobileUser.id }),
      listSharedVoucherForms(mobileUser, jobId),
    ]);

    return NextResponse.json({ success: true, data: mergeVoucherLists(own, shared) });
  } catch (error) {
    console.error('[voucher-forms GET] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load vouchers' },
      { status: 500 },
    );
  }
}
