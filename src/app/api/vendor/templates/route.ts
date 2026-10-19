// GET /api/vendor/templates — this vendor's recent line descriptions (§16).
import type { NextRequest } from 'next/server';
import { requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { recentLineDescriptions } from '@/server/vendorPortal/repository';

export async function GET(req: NextRequest) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  try {
    return vendorJson({ success: true, data: await recentLineDescriptions(guard.principal.vendorId) });
  } catch (error) {
    return vendorErrorResponse(error, 'templates');
  }
}
