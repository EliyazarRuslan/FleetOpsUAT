// Settings → Quotation Approvals: the legacy /q/<token> link switch
// (plan Task 4.8). super_admin only; stored system-wide in fc_app_settings.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, requireRole } from '@/lib/auth';
import { AppSettingsUnavailable, getBooleanSetting, setBooleanSetting } from '@/server/appSettings';
import { logActionAudit } from '@/server/audit';
import { assertSameOrigin, vendorJson } from '@/server/vendorPortal/guard';

const KEY = 'quotation.legacy_link_enabled';
const bodySchema = z.strictObject({ legacyLinkEnabled: z.boolean() });

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

function errorResponse(error: unknown, tag: string): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status);
  if (error instanceof AppSettingsUnavailable) return fail(error.message, error.status);
  console.error(`[settings quotation-links ${tag}]`, error);
  return fail('Settings are unavailable right now — try again shortly', 503);
}

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    return vendorJson({ success: true, data: { legacyLinkEnabled: await getBooleanSetting(KEY) } });
  } catch (error) {
    return errorResponse(error, 'GET');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const crossOrigin = assertSameOrigin(request);
    if (crossOrigin) return crossOrigin;
    const user = await requireRole(request, ['super_admin']);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail('legacyLinkEnabled must be true or false', 400);
    const before = await getBooleanSetting(KEY);
    await setBooleanSetting(KEY, parsed.data.legacyLinkEnabled, user.userId);
    logActionAudit(user, {
      action: 'UPDATE', module: 'settings', recordTable: 'fc_app_settings', recordId: KEY,
      fieldName: 'value', oldValue: String(before), newValue: String(parsed.data.legacyLinkEnabled),
      summary: `Legacy quotation links ${parsed.data.legacyLinkEnabled ? 'switched on' : 'switched off'}`,
    }).catch((e) => console.error('[settings quotation-links PATCH] audit failed:', e));
    return vendorJson({ success: true, data: { legacyLinkEnabled: parsed.data.legacyLinkEnabled } });
  } catch (error) {
    return errorResponse(error, 'PATCH');
  }
}
