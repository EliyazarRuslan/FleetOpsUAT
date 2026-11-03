// Shared guard + response helpers for the Workshop → Vendors portal-login routes.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { assertSameOrigin } from '@/server/vendorPortal/guard';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import { VendorUserError } from '@/server/vendorPortal/users';
import { findActiveWorkshopVendor, type WorkshopVendor } from '@/server/vendorPortal/adminUsers';
import type { AuthUser, Role } from '@/types/auth';

export const MANAGE_USERS_ACTION = 'vendors:manage-users';
/** Legacy (pre-v2) allowlist: without it every logged-in staff role would pass. */
export const MANAGE_USERS_LEGACY_ROLES: Role[] = ['super_admin', 'admin_team'];

const NO_STORE = { 'Cache-Control': 'no-store' };

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function fail(error: string, status: number): NextResponse {
  return json({ success: false, error }, status);
}

export interface VendorAdminContext {
  user: AuthUser;
  vendor: WorkshopVendor;
}

/** Same-origin (mutations) → permission → schema → active WORKSHOP vendor. Returns a response on refusal. */
export async function guardVendorAdmin(
  request: NextRequest, vendorId: string,
): Promise<VendorAdminContext | NextResponse> {
  const crossOrigin = assertSameOrigin(request);
  if (crossOrigin) return crossOrigin;
  const user = await requireModuleAction(request, 'workshop', MANAGE_USERS_ACTION, {
    legacyRoles: MANAGE_USERS_LEGACY_ROLES,
  });
  if (!(await hasVendorPortalSchema(await getReadPool()))) {
    return fail('Vendor portal database not set up', 503);
  }
  const vendor = await findActiveWorkshopVendor(vendorId);
  if (!vendor) return fail('Workshop vendor not found', 404);
  return { user, vendor };
}

export type VendorUserEvent =
  | 'VENDOR_USER_CREATE' | 'VENDOR_USER_RESET' | 'VENDOR_USER_DEACTIVATE' | 'VENDOR_USER_ACTIVATE';

/** Staff-actor audit row; the event name goes in field_name (action is CREATE/UPDATE only). */
export function auditVendorUser(
  user: AuthUser, event: VendorUserEvent, vendorUserId: string, summary: string,
): Promise<void> {
  return logActionAudit(user, {
    action: event === 'VENDOR_USER_CREATE' ? 'CREATE' : 'UPDATE',
    module: 'vendor-portal',
    recordTable: 'fc_vendor_users',
    recordId: vendorUserId,
    fieldName: event,
    summary,
  });
}

export function errorResponse(error: unknown, tag: string, message: string): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status);
  if (error instanceof VendorUserError) return fail(error.message, error.status);
  console.error(`[${tag}]`, error);
  return fail(message, 500);
}
