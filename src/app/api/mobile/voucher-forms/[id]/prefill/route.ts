import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import { getVoucherFormWithOwner } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { listLatestReadings } from '@/server/vehicleReadings/latest';
import { buildPrefill, platesFor } from '@/server/vehicleCondition/prefill';
import { loadAgreements, loadFleetInfo, loadPrefillJob } from '@/server/vehicleCondition/prefillQueries';
import { callerJobAccess } from '@/server/mobile/jobAssignment';

/**
 * GET /api/mobile/voucher-forms/[id]/prefill[?visitSeq=N]
 *
 * Vehicle-condition prefill for each condition-bearing section of the
 * caller's voucher: vehicle plate/model, diagram type, agreement no.,
 * customer email (job → agreement customer → null) and the latest dashboard
 * reading. Someone else's voucher reads as 404. When the caller is no longer
 * on the voucher's job, it is treated as a manual voucher: plate from the
 * voucher row, no agreement, no customer email, no readings. With the feature
 * flag off the section list is empty.
 */
const seqSchema = z.coerce.number().int().min(1).max(1000);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const id = parseVoucherId((await params).id);
    if (id === null) return NextResponse.json({ success: false, error: 'Invalid voucher id' }, { status: 400 });
    const rawSeq = request.nextUrl.searchParams.get('visitSeq');
    const seq = rawSeq == null || rawSeq === '' ? null : seqSchema.safeParse(rawSeq);
    if (seq && !seq.success) return NextResponse.json({ success: false, error: 'Invalid visitSeq' }, { status: 400 });

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }
    if (!conditionEnabled()) return NextResponse.json({ success: true, data: { enabled: false, sections: [] } });

    const template = VOUCHER_TEMPLATES.find((t) => t.id === found.form.voucherType);
    if (!template) return NextResponse.json({ success: false, error: 'Unknown voucher type' }, { status: 422 });

    const pool = await getReadPool();
    const ownJob = found.form.jobId ? (await callerJobAccess(pool, found.form.jobId, mobileUser)) === 'OK' : false;
    const jobId = ownJob ? found.form.jobId : null;
    const [job, readings] = await Promise.all([
      jobId ? loadPrefillJob(pool, jobId) : Promise.resolve(null),
      jobId ? listLatestReadings(pool, jobId, seq ? seq.data : null) : Promise.resolve([]),
    ]);
    const plates = platesFor(template, found.form.vehicleNumber, job);
    // Agreement + customer email only for the caller's own job, never a manual or foreign voucher.
    const [fleet, agreements] = await Promise.all([
      loadFleetInfo(pool, plates),
      ownJob ? loadAgreements(pool, plates) : Promise.resolve(new Map()),
    ]);

    const sections = buildPrefill({ template, voucherVehicleNumber: found.form.vehicleNumber, job, fleet, agreements, readings });
    return NextResponse.json({ success: true, data: { enabled: true, sections } });
  } catch (error) {
    console.error('[voucher-form prefill GET] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load prefill' }, { status: 500 });
  }
}
