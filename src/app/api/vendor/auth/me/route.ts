// The signed-in vendor user. Allowed while a password change is pending so the
// client can route the user to the change-password screen.
import type { NextRequest } from 'next/server';
import { requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { getVendorName } from '@/server/vendorPortal/users';

export async function GET(req: NextRequest) {
  const guard = await requireVendor(req, { allowPasswordChange: true });
  if ('response' in guard) return guard.response;
  const { principal } = guard;
  try {
    const vendorName = await getVendorName(principal.vendorId);
    return vendorJson({
      success: true,
      data: {
        displayName: principal.displayName,
        username: principal.username,
        mustChangePassword: principal.mustChangePassword,
        vendorName,
      },
    });
  } catch (err) {
    console.error('[vendor-auth] me failed:', err instanceof Error ? err.message : String(err));
    return vendorJson({ success: false, error: 'An unexpected error occurred' }, { status: 500 });
  }
}
