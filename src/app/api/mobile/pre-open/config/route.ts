// GET /api/mobile/pre-open/config (spec 2026-11-02 §4, Task 2.3): the tyre
// thresholds the phone's tyre grid flags against, plus `schemaReady`, the
// signal the template picker needs before it offers the pre-open template
// (HARD RULE 4: with the schema absent the template is not offered).
//
// Off means no-op: with the pre-open flag off this is a 404 before auth or any
// read. The schema probe (read pool) runs only with the pre-open AND vehicle
// condition flags both on — the pair that offers the template at all.
import { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { LEGAL_TREAD_MM } from '@/lib/preopen/types';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { getNumberSetting } from '@/server/appSettings';
import { hasPreopenQcSchema } from '@/server/preopen/schema';
import { vendorJson } from '@/server/vendorPortal/guard';

interface MobilePreopenConfig {
  tyreMaxAgeYears: number;
  treadReplaceMm: number;
  legalTreadMm: number;
  schemaReady: boolean;
}

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

async function schemaReady(): Promise<boolean> {
  if (!(preopenQcEnabled() && conditionEnabled())) return false;
  return hasPreopenQcSchema(await getReadPool());
}

async function readConfig(): Promise<MobilePreopenConfig> {
  const [tyreMaxAgeYears, treadReplaceMm, ready] = await Promise.all([
    getNumberSetting('preopen.tyre_max_age_years'),
    getNumberSetting('preopen.tread_replace_mm'),
    schemaReady(),
  ]);
  return { tyreMaxAgeYears, treadReplaceMm, legalTreadMm: LEGAL_TREAD_MM, schemaReady: ready };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!preopenQcEnabled()) return fail('Not found', 404);
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return fail('Unauthorized', 401);
    return vendorJson({ success: true, data: await readConfig() });
  } catch (error) {
    console.error('[preopen] mobile config GET failed:', error);
    return fail('Pre-open settings are unavailable right now — try again shortly', 503);
  }
}
