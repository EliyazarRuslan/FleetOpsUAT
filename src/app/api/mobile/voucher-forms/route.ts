import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { createVoucherForm, findTemplate, listVoucherForms } from '@/server/vehicleVoucherForms/store';
import { createVoucherSchema, MAX_FORM_DATA_JSON } from '@/server/vehicleVoucherForms/schemas';
import { JOB_ONLY_VOUCHER_TYPES } from '@/lib/vehicleVouchers/types';
import { getReadPool } from '@/lib/db';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { isPreopenTemplateId } from '@/lib/vehicleVouchers/catalog';
import { hasPreopenQcSchema } from '@/server/preopen/schema';
import { withJobFacts } from '@/server/vehicleVoucherForms/jobFill';
import { listSharedVoucherForms, mergeVoucherLists } from '@/server/vehicleVoucherForms/sharedList';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { conditionRequiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { OPEN_VOUCHER_UNSIGNED_CODE, openVoucherUnsignedMessage } from '@/lib/vehicleVouchers/retired';
import { isCloseLegType, prepareCloseCreation } from '@/server/rentalVouchers/closeCreation';
import { closeTwoSectionVoucher } from '@/server/rentalVouchers/closeTwoSection';
import { normalisePlate } from '@/server/rentalVouchers/openLink';
import { closePlateOf } from '@/server/rentalVouchers/closePlate';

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

    // A Close is about the car coming back: a real plate, kept in the shared shape.
    const closePlate = isCloseLegType(parsed.data.voucherType) ? closePlateOf(parsed.data.vehicleNumber) : null;
    if (closePlate && !closePlate.ok) {
      return NextResponse.json({ success: false, error: closePlate.error }, { status: 400 });
    }
    const closing = closePlate !== null;
    const plate = closePlate?.ok ? closePlate.plate : (parsed.data.vehicleNumber ?? '').trim();
    const vehicleNumber = closePlate?.ok ? closePlate.plate : parsed.data.vehicleNumber ?? null;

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
    // A Close follows the car's Open: refused while that Open is unsigned. It
    // runs first so the Open's details (the car's own) win over the job's.
    const prep = closing ? await prepareCloseCreation(plate, parsed.data.formData) : null;
    if (prep && !prep.ok) {
      return NextResponse.json(
        {
          success: false,
          error: openVoucherUnsignedMessage(prep.voucherNo, normalisePlate(plate)),
          code: OPEN_VOUCHER_UNSIGNED_CODE,
          openVoucherNo: prep.voucherNo,
        },
        { status: 409 },
      );
    }
    const startData = prep?.ok ? prep.formData : parsed.data.formData;
    const formData = jobId && template
      ? await withJobFacts(await getReadPool(), template, jobId, startData, vehicleNumber)
      : startData;

    const form = await createVoucherForm({
      voucherType: parsed.data.voucherType,
      jobId,
      vehicleNumber,
      company: parsed.data.company ?? null,
      formData,
      createdBy: { id: mobileUser.id, name: mobileUser.fullName ?? mobileUser.email },
    });

    // A Close that follows an old two-section Open finalises that voucher ("Closed on …"); never fails the create.
    if (prep?.ok && prep.link.kind === 'signed' && prep.link.twoSection) {
      try {
        await closeTwoSectionVoucher(prep.link.voucherId, form.voucherNo, { id: mobileUser.id, name: mobileUser.fullName ?? mobileUser.email });
      } catch (error) {
        console.error(`[voucher-forms POST] closing old voucher ${prep.link.voucherNo} on ${form.voucherNo} failed:`, error);
      }
    }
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
