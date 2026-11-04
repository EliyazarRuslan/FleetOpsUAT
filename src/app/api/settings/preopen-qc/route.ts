// Settings → Pre-open QC (spec 2026-11-02 §9, decision E2): the handover
// enforcement mode and the two tyre thresholds. super_admin only; stored
// system-wide in fc_app_settings. 404 while the pre-open flag is off.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, requireRole } from '@/lib/auth';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { ENFORCEMENT_MODES, LEGAL_TREAD_MM, type EnforcementMode } from '@/lib/preopen/types';
import {
  AppSettingsUnavailable,
  NUMBER_SETTINGS,
  getEnumSetting,
  getNumberSetting,
  setEnumSetting,
  setNumberSetting,
} from '@/server/appSettings';
import { logActionAudit } from '@/server/audit';
import { assertSameOrigin, vendorJson } from '@/server/vendorPortal/guard';

const ENFORCEMENT_KEY = 'preopen.enforcement';
const AGE_KEY = 'preopen.tyre_max_age_years';
const TREAD_KEY = 'preopen.tread_replace_mm';

interface PreopenQcSettings {
  enforcement: EnforcementMode;
  tyreMaxAgeYears: number;
  treadReplaceMm: number;
}

const ranged = (key: keyof typeof NUMBER_SETTINGS) =>
  z.number().min(NUMBER_SETTINGS[key].min).max(NUMBER_SETTINGS[key].max);

const bodySchema = z
  .strictObject({
    enforcement: z.enum(ENFORCEMENT_MODES).optional(),
    tyreMaxAgeYears: ranged(AGE_KEY).optional(),
    treadReplaceMm: ranged(TREAD_KEY).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one setting' });

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });
const notFound = (): NextResponse => fail('Not found', 404);
const withLegal = (s: PreopenQcSettings) => ({ ...s, legalTreadMm: LEGAL_TREAD_MM });

function errorResponse(error: unknown, tag: string): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status);
  if (error instanceof AppSettingsUnavailable) return fail(error.message, error.status);
  if (error instanceof RangeError) return fail(error.message, 400);
  console.error(`[preopen] settings ${tag} failed:`, error);
  return fail('Settings are unavailable right now — try again shortly', 503);
}

async function readSettings(): Promise<PreopenQcSettings> {
  const [enforcement, tyreMaxAgeYears, treadReplaceMm] = await Promise.all([
    getEnumSetting(ENFORCEMENT_KEY),
    getNumberSetting(AGE_KEY),
    getNumberSetting(TREAD_KEY),
  ]);
  return { enforcement, tyreMaxAgeYears, treadReplaceMm };
}

type Actor = Awaited<ReturnType<typeof requireRole>>;

function audit(user: Actor, key: string, oldValue: string, newValue: string): void {
  logActionAudit(user, {
    action: 'UPDATE', module: 'settings', recordTable: 'fc_app_settings', recordId: key,
    fieldName: 'value', oldValue, newValue,
    summary: `Pre-open setting ${key} changed from ${oldValue} to ${newValue}`,
  }).catch((e) => console.error('[preopen] settings PATCH audit failed:', e));
}

/** Writes only the keys that changed, one audit row each (fire-and-forget). */
async function applyChanges(user: Actor, before: PreopenQcSettings, next: PreopenQcSettings): Promise<void> {
  if (next.enforcement !== before.enforcement) {
    await setEnumSetting(ENFORCEMENT_KEY, next.enforcement, user.userId);
    audit(user, ENFORCEMENT_KEY, before.enforcement, next.enforcement);
  }
  if (next.tyreMaxAgeYears !== before.tyreMaxAgeYears) {
    await setNumberSetting(AGE_KEY, next.tyreMaxAgeYears, user.userId);
    audit(user, AGE_KEY, String(before.tyreMaxAgeYears), String(next.tyreMaxAgeYears));
  }
  if (next.treadReplaceMm !== before.treadReplaceMm) {
    await setNumberSetting(TREAD_KEY, next.treadReplaceMm, user.userId);
    audit(user, TREAD_KEY, String(before.treadReplaceMm), String(next.treadReplaceMm));
  }
}

export async function GET(request: NextRequest) {
  if (!preopenQcEnabled()) return notFound();
  try {
    await requireRole(request, ['super_admin']);
    return vendorJson({ success: true, data: withLegal(await readSettings()) });
  } catch (error) {
    return errorResponse(error, 'GET');
  }
}

export async function PATCH(request: NextRequest) {
  if (!preopenQcEnabled()) return notFound();
  try {
    const crossOrigin = assertSameOrigin(request);
    if (crossOrigin) return crossOrigin;
    const user = await requireRole(request, ['super_admin']);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid pre-open settings', 400);
    const before = await readSettings();
    const next: PreopenQcSettings = { ...before, ...parsed.data };
    await applyChanges(user, before, next);
    return vendorJson({ success: true, data: withLegal(next) });
  } catch (error) {
    return errorResponse(error, 'PATCH');
  }
}
