import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { assertSameOrigin } from '@/server/vendorPortal/guard';
import { assignVendor, ReleaseError } from '@/server/vendorPortal/release';
import { WORKSHOP_WRITE_ROLES } from '../../access';

const bodySchema = z.object({ vendorId: z.string().trim().min(1).max(100) });

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

/**
 * PATCH /api/workshop/[id]/vendor  { vendorId }
 *
 * CCE picks / changes the vendor of a workshop job while its ORIGINAL quotation
 * is still AWAITING_VENDOR (or none exists yet) — releases the job to that
 * vendor's portal and e-mails its users. Gated like other workshop job
 * changes (workshop::status-change).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const crossOrigin = assertSameOrigin(request);
    if (crossOrigin) return crossOrigin;
    const user = await requireModuleAction(request, 'workshop', 'status-change', { legacyRoles: WORKSHOP_WRITE_ROLES });

    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid request', 400);

    const result = await assignVendor({ workshopJobId: id, vendorId: parsed.data.vendorId, actorUserId: user.userId });

    logActionAudit(user, {
      action: 'UPDATE', module: 'workshop', recordTable: 'workshop_jobs', recordId: id,
      fieldName: 'vendor_id', newValue: parsed.data.vendorId,
      summary: `Assigned workshop job to vendor ${parsed.data.vendorId}`,
    }).catch((e) => console.error('[workshop vendor PATCH] audit failed:', e));

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError || error instanceof ReleaseError) return fail(error.message, error.status);
    console.error('[workshop vendor PATCH]', error);
    return fail('Failed to assign the vendor', 500);
  }
}
