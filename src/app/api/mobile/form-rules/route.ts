import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { loadEffectiveFormRules } from '@/server/formRules/store';

/**
 * GET /api/mobile/form-rules — effective required-field rules for every
 * mobile form: { [formKey]: { [fieldKey]: boolean } }. Any signed-in mobile
 * user; the app caches it offline and falls back to catalog defaults.
 */
export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const rules = await loadEffectiveFormRules();
    return NextResponse.json({ success: true, data: rules }, { headers: { 'Cache-Control': 'private, max-age=60' } });
  } catch (error) {
    console.error('[mobile form-rules] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load form rules' }, { status: 500 });
  }
}
