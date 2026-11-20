// Settings → Maximo Sync summary (spec 2026-11-20). super_admin only, read pool
// only. 404 while the sync mode is off or its tables are not installed.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError, requireRole } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { maximoSyncMode } from '@/server/maximo/config';
import { hasMaximoSyncSchema } from '@/server/maximo/schema';
import { loadMaximoSyncSummary } from '@/server/maximo/summary';
import { vendorJson } from '@/server/vendorPortal/guard';

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });
const notFound = (): NextResponse => fail('Not found', 404);

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status);
  console.error('[maximo] settings GET failed:', error);
  return fail('Maximo sync status is unavailable right now — try again shortly', 503);
}

export async function GET(request: NextRequest) {
  if (maximoSyncMode() === 'off') return notFound();
  try {
    await requireRole(request, ['super_admin']);
    if (!(await hasMaximoSyncSchema(await getReadPool()))) return notFound();
    return vendorJson({ success: true, data: await loadMaximoSyncSummary() });
  } catch (error) {
    return errorResponse(error);
  }
}
