// Vendor portal logout: idempotent — always clears the cookie and returns 200.
import type { NextRequest } from 'next/server';
import { assertSameOrigin, vendorJson } from '@/server/vendorPortal/guard';
import { clearVendorCookie, verifyVendorRequest } from '@/server/vendorPortal/session';
import { auditVendor } from '@/server/vendorPortal/audit';

export async function POST(req: NextRequest) {
  const csrf = assertSameOrigin(req);
  if (csrf) return csrf;
  // verifyVendorRequest fails closed (null) on any error, so logout never 500s.
  const principal = await verifyVendorRequest(req);
  const res = vendorJson({ success: true });
  clearVendorCookie(res);
  if (principal) {
    await auditVendor(
      'VENDOR_LOGOUT',
      { id: principal.vendorUserId, username: principal.username, displayName: principal.displayName },
      'Vendor signed out',
    );
  }
  return res;
}
