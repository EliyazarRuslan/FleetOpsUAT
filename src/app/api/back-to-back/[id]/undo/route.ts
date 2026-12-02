/**
 * POST /api/back-to-back/[id]/undo  { reason }
 *
 * Office undo of a Back-To-Back (context 2026-12-02). Allowed only while the
 * row is OPEN, is the latest link of its chain, and B's job is untouched
 * (src/server/backToBack/undoChecks.ts). In ONE write transaction
 * (src/server/backToBack/undo.ts): row UNDONE, B's job cancelled, cover back
 * to "A covers R", B's custody leg closed "Undone", R's job back to Ready To
 * Return with A owed, History on both jobs. Refusals answer 409 with the
 * reason; audit + board refresh run after commit.
 *
 * Gate: detailing module, sensitive action `back-to-back-undo`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { undoBackToBack } from '@/server/backToBack/undo';
import { autoTagAfterSave } from '@/server/claims/earlyJobTagging';
import { resolveActorName } from '@/server/detailing/jobActions';
import { pushJobUpdated } from '@/server/events';

const TAG = '[back-to-back undo]';

const bodySchema = z.object({
  reason: z.string().trim().min(1, 'Say why you are undoing it.').max(L.reasonText),
});

const idSchema = z.coerce.number().int().positive();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'detailing', 'back-to-back-undo', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'traffic_controller'],
    });

    const idParsed = idSchema.safeParse((await params).id);
    if (!idParsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid Back-To-Back id' }, { status: 400 });
    }
    const id = idParsed.data;

    const parsed = bodySchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
        { status: 400 },
      );
    }
    const { reason } = parsed.data;

    const actor = { name: await resolveActorName(user.userId, user.email), email: user.email };
    const result = await undoBackToBack({ id, reason, actor });
    if (!result.ok) {
      return NextResponse.json({ success: false, code: result.code, error: result.message }, { status: result.status });
    }

    const { row, writes, bJobBefore, sourceBefore } = result;
    const who = { userId: user.userId, email: user.email, fullName: actor.name };
    const audit = (entry: Parameters<typeof logActionAudit>[1]) =>
      logActionAudit(who, entry).catch((e) => console.error(`${TAG} audit failed:`, e));
    audit({
      action: 'UPDATE', module: 'back-to-back', recordTable: 'fc_back_to_back', recordId: String(id),
      fieldName: 'status', oldValue: 'OPEN', newValue: JSON.stringify(writes),
      summary: `Back-To-Back undone: ${row.actualVehicle}'s job cancelled, ${row.customerVehicle}'s job back to Ready To Return · ${reason}`,
    });
    if (row.bJobId) {
      // Same audit shape as a Command Center cancel — the Cancelled rail reads who/when from it.
      audit({
        action: 'UPDATE', module: 'detailing', recordTable: 'fc_detailing_jobs', recordId: row.bJobId,
        fieldName: 'status', oldValue: bJobBefore || undefined, newValue: 'CANCELLED',
        summary: `Cancelled by Back-To-Back undo · ${reason}`,
      });
      pushJobUpdated({ id: row.bJobId });
      // A cancelled job earns no Early Job $25 (same as the Cancel action).
      await autoTagAfterSave(row.bJobId, { userId: user.userId, email: user.email });
    }
    audit({
      action: 'UPDATE', module: 'detailing', recordTable: 'fc_detailing_jobs', recordId: row.sourceJobId,
      fieldName: 'status', oldValue: sourceBefore || undefined, newValue: 'READY_RETURN',
      summary: `Back-To-Back undone: replacement ${row.plannedVehicle} owed again`,
    });
    pushJobUpdated({ id: row.sourceJobId });

    return NextResponse.json({
      success: true,
      data: { id, status: 'UNDONE', bJobId: row.bJobId, sourceJobId: row.sourceJobId },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error(`${TAG} failed:`, error);
    return NextResponse.json({ success: false, error: 'Failed to undo the Back-To-Back' }, { status: 500 });
  }
}
