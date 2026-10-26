// Settings → Damage rate card: edit one row (spec 2026-10-26 §2 decision 2, §9).
// rate null = "price needed". Every change is audited by the store.
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getPool } from '@/lib/db';
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import { isValidRate } from '@/lib/damageBilling/rateCard';
import { updateRate } from '@/server/damageBilling/rates';
import { assertSameOrigin, requireJson, vendorJson } from '@/server/vendorPortal/guard';
import { errorResponse, fail, notFound } from '../respond';

const CODE = /^[A-Z0-9_]{1,60}$/;

const bodySchema = z.strictObject({
  rate: z.number().refine(isValidRate, 'Rate must be 0–100,000 with at most 2 decimals').nullable(),
  active: z.boolean(),
  label: z.string().trim().min(1, 'Label is required').max(200, 'Label too long').optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const guard = assertSameOrigin(request) ?? requireJson(request);
    if (guard) return guard;
    const user = await requireRole(request, ['super_admin']);
    if (!damageBillingEnabled()) return notFound();
    const { code } = await params;
    if (!CODE.test(code)) return fail('Invalid rate code', 400);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid payload', 400);

    const result = await updateRate(await getPool(), code, parsed.data, user);
    if (result.status === 'not_ready') return notFound();
    if (result.status === 'not_found') return fail(`Unknown rate code ${code}`, 409);
    return vendorJson({ success: true, data: result.rate });
  } catch (error) {
    return errorResponse(error, 'PATCH');
  }
}
