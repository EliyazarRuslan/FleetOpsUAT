import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormForCaller } from '@/server/vehicleVoucherForms/access';
import { getReadPool } from '@/lib/db';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { loadVoucherPrefill } from '@/server/vehicleCondition/sectionContext';
import { loadLastOdometers, withLastOdometers } from '@/server/vehicleCondition/lastOdometer';

/**
 * GET /api/mobile/voucher-forms/[id]/prefill[?visitSeq=N]
 *
 * Vehicle-condition prefill for each condition-bearing section of the
 * caller's voucher: vehicle plate/model, diagram type, agreement no.,
 * customer email (job → agreement customer → null), the latest dashboard
 * reading and — for a check-out — the last odometer on record for the vehicle. Someone else's voucher reads as 404. When the caller is no longer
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

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }
    if (!conditionEnabled()) return NextResponse.json({ success: true, data: { enabled: false, sections: [] } });

    // A voucher saved on a removed form has no condition sections.
    const template = findTemplate(found.form.voucherType);
    if (!template) return NextResponse.json({ success: true, data: { enabled: true, sections: [] } });

    const pool = await getReadPool();
    const { sections } = await loadVoucherPrefill(pool, template, found.form, mobileUser, { visitSeq: seq ? seq.data : null });
    const known = await loadLastOdometers(pool, sections.flatMap((s) => (s.vehicleNumber && s.role !== 'CHECK_IN' ? [s.vehicleNumber] : [])));
    return NextResponse.json({ success: true, data: { enabled: true, sections: withLastOdometers(sections, known) } });
  } catch (error) {
    console.error('[voucher-form prefill GET] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load prefill' }, { status: 500 });
  }
}
