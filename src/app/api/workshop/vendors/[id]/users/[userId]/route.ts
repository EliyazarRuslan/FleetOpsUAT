import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resetVendorPassword, setVendorUserActive } from '@/server/vendorPortal/users';
import { findVendorUserOfVendor, generateTempPassword } from '@/server/vendorPortal/adminUsers';
import { auditVendorUser, errorResponse, fail, guardVendorAdmin, json } from '../shared';

/**
 * PATCH /api/workshop/vendors/:id/users/:userId  { action: 'reset' | 'deactivate' | 'activate' }
 *
 * reset returns the new temp password ONCE. Gated by
 * workshop::__action__:vendors:manage-users (super_admin bypasses).
 */

type Ctx = { params: Promise<{ id: string; userId: string }> };

const patchSchema = z.object({ action: z.enum(['reset', 'deactivate', 'activate']) });

export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const { id, userId } = await params;
    const ctx = await guardVendorAdmin(request, id);
    if (ctx instanceof NextResponse) return ctx;

    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail('action must be reset, deactivate or activate', 400);

    const target = await findVendorUserOfVendor(userId, ctx.vendor.id);
    if (!target) return fail('Vendor user not found', 404);

    if (parsed.data.action === 'reset') {
      const tempPassword = generateTempPassword(target.username);
      await resetVendorPassword(target.id, tempPassword);
      await auditVendorUser(ctx.user, 'VENDOR_USER_RESET', target.id, `Reset password for vendor portal user ${target.username}`);
      return json({ success: true, data: { tempPassword } });
    }

    const active = parsed.data.action === 'activate';
    await setVendorUserActive(target.id, active);
    await auditVendorUser(
      ctx.user,
      active ? 'VENDOR_USER_ACTIVATE' : 'VENDOR_USER_DEACTIVATE',
      target.id,
      `${active ? 'Activated' : 'Deactivated'} vendor portal user ${target.username}`,
    );
    return json({ success: true, data: { active } });
  } catch (error) {
    return errorResponse(error, 'workshop/vendors/users PATCH', 'Failed to update vendor user');
  }
}
