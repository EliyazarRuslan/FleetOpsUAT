import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createVendorUser, listVendorUsers, normaliseUsername, type VendorUserListItem } from '@/server/vendorPortal/users';
import { generateTempPassword } from '@/server/vendorPortal/adminUsers';
import { auditVendorUser, errorResponse, fail, guardVendorAdmin, json } from './shared';

/**
 * Vendor portal users of one WORKSHOP vendor (Settings → Vendors → Users).
 *
 *   GET  /api/settings/vendors/:id/users  — list
 *   POST /api/settings/vendors/:id/users  — create; the temp password is returned ONCE
 *
 * Gated by settings::__action__:vendors:manage-users (super_admin bypasses).
 */

type Ctx = { params: Promise<{ id: string }> };

const createSchema = z.object({
  username: z.string().trim().email().max(150),
  displayName: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(255).nullable().optional(),
});

export async function GET(request: NextRequest, { params }: Ctx) {
  try {
    const { id } = await params;
    const ctx = await guardVendorAdmin(request, id);
    if (ctx instanceof NextResponse) return ctx;
    const users = await listVendorUsers(ctx.vendor.id);
    return json({ success: true, data: users });
  } catch (error) {
    return errorResponse(error, 'settings/vendors/users GET', 'Failed to load vendor users');
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const { id } = await params;
    const ctx = await guardVendorAdmin(request, id);
    if (ctx instanceof NextResponse) return ctx;

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid request', 400);

    const username = normaliseUsername(parsed.data.username);
    const displayName = parsed.data.displayName;
    const email = parsed.data.email ?? username;
    const tempPassword = generateTempPassword(username);
    const { id: userId } = await createVendorUser({
      vendorId: ctx.vendor.id, username, displayName, email, tempPassword, createdBy: ctx.user.userId,
    });
    await auditVendorUser(ctx.user, 'VENDOR_USER_CREATE', userId, `Created vendor portal user ${username} for ${ctx.vendor.name}`);

    const user: VendorUserListItem = {
      id: userId, username, displayName, email, active: true, mustChangePassword: true, lastLoginAt: null, lockedUntil: null,
    };
    return json({ success: true, data: { user, tempPassword } }, 201);
  } catch (error) {
    return errorResponse(error, 'settings/vendors/users POST', 'Failed to create vendor user');
  }
}
