import { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormForCaller, voucherCallerOf } from '@/server/vehicleVoucherForms/access';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { ConditionError, getConditionsForVoucher } from '@/server/vehicleCondition/store';
import { baselineFor, baselineView, compareWith, conditionErrorResponse, mobileConditionView } from '@/server/vehicleCondition/api';
import { loadVoucherPrefill } from '@/server/vehicleCondition/sectionContext';

/**
 * GET /api/mobile/voucher-forms/[id]/conditions
 *
 * One entry per condition-bearing section of the caller's voucher:
 * `{ sectionKey, role, locked, condition | null, baseline | null, compare | null }`.
 * `baseline` (CHECK_IN; with pre-open QC on, also the rental open leg's
 * QC-passed pre-open) carries just readings + marks — never another
 * voucher's agreement, inspector, GPS or photos — and, from another voucher
 * when the caller is not on this voucher's job, marks only (no note, no
 * readings; spec §7); own photos come without
 * their staff-only `originalUrl`. Foreign voucher → 404;
 * flag off → 404.
 */
const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    if (!conditionEnabled()) return fail('Not found', 404);
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return fail('Unauthorized', 401);
    const id = parseVoucherId((await params).id);
    if (id === null) return fail('Invalid voucher id', 400);

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) return fail('Voucher not found', 404);
    // A voucher saved on a removed form has no condition sections.
    const template = findTemplate(found.form.voucherType);
    if (!template) return NextResponse.json({ success: true, data: { sections: [] } });

    const [conditions, prefill] = await Promise.all([
      getConditionsForVoucher(id, voucherCallerOf(mobileUser)),
      loadVoucherPrefill(await getReadPool(), template, found.form, mobileUser, { withReadings: false }),
    ]);
    const locks = found.form.sectionLocks ?? {};

    const sections = await Promise.all(template.sections.flatMap((section) => {
      const spec = section.condition;
      if (!spec) return [];
      return [(async () => {
        const condition = conditions.find((c) => c.sectionKey === section.key) ?? null;
        const plate = condition?.vehicleNumber ?? prefill.sections.find((s) => s.sectionKey === section.key)?.vehicleNumber ?? null;
        const baseline = await baselineFor(
          spec, id, plate, { callerOnJob: prefill.jobId !== null, handOverVoucherId: prefill.handOverVoucherId },
          { sectionKey: section.key, category: template.category },
        );
        return {
          sectionKey: section.key,
          role: spec.role,
          locked: Object.hasOwn(locks, section.key) || Boolean(condition?.lockedAt),
          condition: condition ? mobileConditionView(condition) : null,
          baseline: baseline ? baselineView(baseline) : null,
          compare: condition ? compareWith(baseline, condition) : null,
        };
      })()];
    }));
    return NextResponse.json({ success: true, data: { sections } });
  } catch (error) {
    if (error instanceof ConditionError) return conditionErrorResponse(error);
    console.error('[voucher-form conditions GET] failed:', error);
    return fail('Failed to load vehicle conditions', 500);
  }
}
