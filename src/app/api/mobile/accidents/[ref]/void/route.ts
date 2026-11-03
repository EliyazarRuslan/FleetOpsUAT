import type { NextRequest } from 'next/server';
import { voidReportSchema } from '@/lib/accidents/schemas';
import { voidReport } from '@/server/accidents/reportLifecycle';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, jsonBody, mobileAccidentRoute, ok } from '@/server/accidents/mobile/http';
import { actorOf } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/void — { reason }. Needs accidents:report-create
 * (the phone never holds the office's report-void); only the CCR who started the
 * statement, and only before it is signed (a signed statement is voided by the
 * office with report-void). Audited as a REPORT event.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  return mobileAccidentRoute(request, 'void', async (user) => {
    const parsed = voidReportSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Give a reason', { code: 'INVALID' });
    const view = await loadMobileReport((await params).ref, user);
    if (view.createdByMobileUserId !== user.id) return fail(403, 'Only the person who started this statement can cancel it');
    if (view.status !== 'DRAFT') return fail(409, 'A signed statement can only be voided by the office', { code: 'NOT_DRAFT' });
    await voidReport(view.id, parsed.data, actorOf(user));
    return ok({ id: view.id, status: 'VOID' });
  }, 'report-create');
}
