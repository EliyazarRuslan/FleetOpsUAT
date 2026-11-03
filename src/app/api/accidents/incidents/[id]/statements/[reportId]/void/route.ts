import type { NextRequest } from 'next/server';
import { voidReportSchema } from '@/lib/accidents/schemas';
import { voidReport } from '@/server/accidents/reportLifecycle';
import { fail, jsonBody, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * POST /api/accidents/incidents/[id]/statements/[reportId]/void — { reason }.
 * Draft or signed; audited as a REPORT event. Needs accidents:report-void.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  return staffAccidentRoute(request, 'statement-void', 'report-void', async (user) => {
    const parsed = voidReportSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Give a reason', { code: 'INVALID' });
    const { id, reportId } = await params;
    await loadCaseStatement(id, reportId);
    await voidReport(reportId, parsed.data, staffActor(user));
    return ok({ id: reportId, status: 'VOID' });
  });
}
