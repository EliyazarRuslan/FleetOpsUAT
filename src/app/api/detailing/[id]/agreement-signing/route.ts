/**
 * GET /api/detailing/[id]/agreement-signing — the job's active signing,
 * its history, and (while it is being placed or awaited) the page previews
 * and default Hirer box. Retry failed or stalled stamps after cooldown.
 */
import { getPool } from '@/lib/db';
import { NextResponse, type NextRequest } from 'next/server';
import { placementFor, signingView } from '@/server/agreementSigning/dashboardView';
import { stampRetryDue } from '@/server/agreementSigning/stampRetry';
import { finishStamp } from '@/server/agreementSigning/finishStamp';
import { runAfter, signingRoute } from '@/server/agreementSigning/routeKit';
import { getActiveForJob, getHistoryForJob } from '@/server/agreementSigning/store';
import type { SigningRow } from '@/server/agreementSigning/types';

async function placementOrNull(jobId: string, row: SigningRow | null) {
  if (!row || (row.status !== 'placing' && row.status !== 'awaiting')) return null;
  try {
    return await placementFor(jobId, row);
  } catch (error) {
    console.error('[agreement-signing] page previews unavailable', row.id, error);
    return null;
  }
}

export function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return signingRoute(request, context, 'view', 'GET', async ({ jobId, pool }) => {
    const [active, history] = await Promise.all([getActiveForJob(pool, jobId), getHistoryForJob(pool, jobId)]);
    if (active && stampRetryDue(active)) {
      runAfter(async () => finishStamp(await getPool(), active.id));
    }
    return NextResponse.json({
      success: true,
      data: {
        active: active ? signingView(active) : null,
        history: history.map(signingView),
        placement: await placementOrNull(jobId, active),
      },
    });
  });
}
