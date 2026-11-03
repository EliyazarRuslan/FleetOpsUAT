import { NextResponse, type NextRequest } from 'next/server';
import { revealRequestSchema } from '@/lib/accidents/schemas';
import { revealNric } from '@/server/accidents/reportLifecycle';
import { fail, jsonBody, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';
import { REVEAL_LIMIT } from '@/server/accidents/web/nricGate';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * POST /api/accidents/incidents/[id]/statements/[reportId]/reveal —
 * { target: {who:'driver'} | {who:'thirdParty'|'passenger'|'injured', id}, reason }.
 * The one place a clear NRIC leaves the server: returned once, never cached
 * (no-store), and an NRIC_REVEAL event (who + reason, never the number) commits
 * with the read. Needs accidents:reveal-nric (sensitive); 10 reveals / 15 min.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  const res = await staffAccidentRoute(request, 'nric-reveal', 'reveal-nric', async (user) => {
    const parsed = revealRequestSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Say whose NRIC and why', { code: 'INVALID' });
    const limited = await staffRateLimited('reveal', user.userId, REVEAL_LIMIT);
    if (limited) return limited;
    const { id, reportId } = await params;
    await loadCaseStatement(id, reportId);
    const nric = await revealNric(reportId, parsed.data, staffActor(user));
    return NextResponse.json({ success: true, data: { nric } });
  });
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  res.headers.set('Pragma', 'no-cache');
  return res;
}
