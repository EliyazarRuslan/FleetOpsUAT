import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReadPool } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormForCaller, voucherCallerOf } from '@/server/vehicleVoucherForms/access';
import { checkRateLimit } from '@/lib/rate-limit';
import { resolveZone } from '@/lib/vehicleCondition/diagrams';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { conditionInputSchema } from '@/lib/vehicleCondition/schemas';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { formRetiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { ConditionError, conditionSpecFor, upsertCondition } from '@/server/vehicleCondition/store';
import {
  baselineFor, compareWith, conditionErrorResponse, CONDITION_PUT_LIMIT, CONDITION_SIGN_PUT_LIMIT, mobileConditionView, SECTION_KEY,
} from '@/server/vehicleCondition/api';
import { resolveSectionContext } from '@/server/vehicleCondition/sectionContext';

/**
 * PUT /api/mobile/voucher-forms/[id]/conditions/[sectionKey][?visitSeq=N]
 *
 * Save (create or replace) the vehicle condition of one section of the
 * caller's DRAFT voucher. Body = conditionInputSchema (strict — client ids,
 * readings, marks; nothing about WHICH vehicle). Plate, diagram type,
 * agreement, job and visit come from the server's section context only.
 * Idempotent by the client condition id; 409 when the section is locked /
 * the voucher is no longer a draft / the id belongs elsewhere (`existingId`).
 * Rate limited per mobile user (autosave-friendly); `?sign=1` (the save just
 * before a signature) has a budget of its own. Flag off → 404.
 * A voucher saved on a removed form is 409 FORM_RETIRED.
 */
const seqSchema = z.coerce.number().int().min(1).max(1000);
const fail = (error: string, status: number, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

type Params = { params: Promise<{ id: string; sectionKey: string }> };

export async function PUT(request: NextRequest, { params }: Params): Promise<NextResponse> {
  try {
    if (!conditionEnabled()) return fail('Not found', 404);
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return fail('Unauthorized', 401);

    // The save before a signature has its own budget, so autosave can never use up what signing needs.
    const beforeSign = request.nextUrl.searchParams.get('sign') === '1';
    const limit = beforeSign
      ? await checkRateLimit(`mobile-condition-sign-put:${mobileUser.id}`, CONDITION_SIGN_PUT_LIMIT)
      : await checkRateLimit(`mobile-condition-put:${mobileUser.id}`, CONDITION_PUT_LIMIT);
    if (!limit.allowed) {
      if (limit.justTripped) console.warn('[voucher-form condition PUT] rate limited', { mobileUserId: mobileUser.id, beforeSign });
      return NextResponse.json(
        { success: false, error: 'Too many saves — wait a moment and try again' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.resetIn / 1000)) } },
      );
    }

    const raw = await params;
    const id = parseVoucherId(raw.id);
    if (id === null) return fail('Invalid voucher id', 400);
    if (!SECTION_KEY.test(raw.sectionKey)) return fail('Invalid section', 400);
    const rawSeq = request.nextUrl.searchParams.get('visitSeq');
    const seq = rawSeq == null || rawSeq === '' ? null : seqSchema.safeParse(rawSeq);
    if (seq && !seq.success) return fail('Invalid visitSeq', 400);

    const parsed = conditionInputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid condition', 400);

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) return fail('Voucher not found', 404);
    const template = findTemplate(found.form.voucherType);
    if (!template) return formRetiredResponse();
    const spec = conditionSpecFor(template, raw.sectionKey);
    if (!spec) return fail('This section has no vehicle condition', 400, 'NO_CONDITION');

    const ctx = await resolveSectionContext(
      await getReadPool(), template, found.form, raw.sectionKey, mobileUser, seq ? seq.data : null,
    );
    if (!ctx?.vehicleNumber) return fail('No vehicle is known for this section', 422, 'NO_VEHICLE');

    const baseline = await baselineFor(
      spec, id, ctx.vehicleNumber, { callerOnJob: ctx.jobId !== null, handOverVoucherId: ctx.handOverVoucherId },
      { sectionKey: raw.sectionKey, category: template.category },
    );
    const condition = await upsertCondition(
      voucherCallerOf(mobileUser),
      id,
      raw.sectionKey,
      parsed.data,
      {
        sectionCondition: spec,
        vehicleNumber: ctx.vehicleNumber,
        diagramType: ctx.diagramType,
        chassisNo: ctx.chassisNo,
        agreementNo: ctx.agreementNo,
        jobId: ctx.jobId,
        visitSeq: ctx.visitSeq,
        baselineConditionId: baseline?.id ?? null,
        zoneOf: (mark) => resolveZone(ctx.diagramType, mark.view, mark.x, mark.y).label,
      },
    );
    return NextResponse.json({ success: true, data: { condition: mobileConditionView(condition), compare: compareWith(baseline, condition) } });
  } catch (error) {
    if (error instanceof ConditionError) return conditionErrorResponse(error);
    console.error('[voucher-form condition PUT] failed:', error);
    return fail('Failed to save the vehicle condition', 500);
  }
}
