// Settings → Maximo Sync manual retry (spec 2026-11-20): puts one held or failed
// job back in the queue. super_admin only; 404 while the mode is off.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, requireRole } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { maximoSyncMode } from '@/server/maximo/config';
import { hasMaximoSyncSchema } from '@/server/maximo/schema';
import { requestRetry } from '@/server/maximo/store';
import { assertSameOrigin, vendorJson } from '@/server/vendorPortal/guard';

const bodySchema = z.strictObject({ workshopJobId: z.string().trim().min(1).max(100) });

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });
const notFound = (): NextResponse => fail('Not found', 404);

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status);
  console.error('[maximo] settings retry failed:', error);
  return fail('The retry could not be requested right now — try again shortly', 503);
}

export async function POST(request: NextRequest) {
  if (maximoSyncMode() === 'off') return notFound();
  try {
    const crossOrigin = assertSameOrigin(request);
    if (crossOrigin) return crossOrigin;
    const user = await requireRole(request, ['super_admin']);
    if (!(await hasMaximoSyncSchema(await getReadPool()))) return notFound();
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail('Send the workshop job to retry', 400);
    const { workshopJobId } = parsed.data;
    if (!(await requestRetry(workshopJobId, user.userId))) return notFound();
    logActionAudit(user, {
      action: 'UPDATE', module: 'maximo_sync', recordTable: 'fc_maximo_work_orders', recordId: workshopJobId,
      fieldName: 'sync_status', newValue: 'PENDING',
      summary: `maximo_sync.retry: workshop job ${workshopJobId} put back in the Maximo queue`,
    }).catch((e) => console.error('[maximo] settings retry audit failed:', e));
    return vendorJson({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
