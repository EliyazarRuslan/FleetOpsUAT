import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rolesOf, type AuthUser } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import { getPool } from '@/lib/db';
import { canEditField, canViewModule } from '@/server/fieldPermissions';
import { logActionAudit } from '@/server/audit';
import { pushJobUpdated } from '@/server/events';
import { reorderSlotJobs, SlotOrderConflictError, type ReorderResult } from '@/server/detailing/slotOrder';
import { isReorderableSlot, MAX_REORDER_IDS, reorderSlotLabel } from '@/lib/slotReorder';

/**
 * PATCH /api/detailing/reorder — set the run order of the jobs in one timed
 * slot (09:30 / 11:30 / 13:30) so every CCE sees the same sequence.
 *
 * Body: { date: 'YYYY-MM-DD', slot: '0930' | '1130' | '1330',
 *         orderedIds: string[]   // the slot's jobs (or a filtered subset) in the new order
 *         movedId?: string }     // the job the CCE moved — audited
 * 200 { success, data: { date, slot, order } } · 400 invalid body / slot ·
 * 403 no permission · 409 an id is no longer an on-board job of that slot.
 */

const ID = z.string().trim().min(1).max(100);

const bodySchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
    slot: z.string().trim().refine(isReorderableSlot, 'Only the 09:30, 11:30 and 13:30 slots can be reordered'),
    orderedIds: z
      .array(ID)
      .min(1, 'orderedIds must list at least one job')
      .max(MAX_REORDER_IDS, `orderedIds may list at most ${MAX_REORDER_IDS} jobs`)
      .refine((ids) => new Set(ids).size === ids.length, 'Each job may appear only once in orderedIds'),
    movedId: ID.optional(),
  })
  .refine((b) => !b.movedId || b.orderedIds.includes(b.movedId), {
    message: 'movedId must be one of orderedIds',
    path: ['movedId'],
  });

type ReorderBody = z.infer<typeof bodySchema>;

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, data: null, error, ...extra }, { status });

/**
 * Run order is a planner edit: a dedicated `slotOrder` grant, or — so the
 * feature works before an admin grants the new key — the existing Time Slot
 * grant (whoever may move a job between slots may sequence it within one).
 */
async function canReorder(user: AuthUser): Promise<boolean> {
  const roles = rolesOf(user);
  if (roles.includes('super_admin')) return true;
  if (await canEditField(roles, 'detailing', 'slotOrder')) return true;
  return canEditField(roles, 'detailing', 'timeSlot');
}

/** One history line on the job the CCE actually moved. Best-effort. */
function auditMove(user: AuthUser, body: ReorderBody, result: ReorderResult): void {
  if (!body.movedId) return;
  const from = result.previous.indexOf(body.movedId) + 1;
  const to = result.order.indexOf(body.movedId) + 1;
  if (from === to) return;
  logActionAudit(user, {
    action: 'UPDATE',
    module: 'detailing',
    recordTable: 'fc_detailing_jobs',
    recordId: body.movedId,
    fieldName: 'slotOrder',
    oldValue: String(from),
    newValue: String(to),
    summary: `Run order in ${reorderSlotLabel(body.slot)} on ${body.date}: position ${from} → ${to} of ${result.order.length}`,
  }).catch((e) => console.error('[detailing reorder] audit failed:', e));
}

/** Other CCEs' boards refetch on job:updated. Best-effort. */
function broadcast(body: ReorderBody, result: ReorderResult): void {
  try {
    pushJobUpdated({ id: body.movedId ?? result.order[0] });
  } catch (emitErr) {
    console.error('[detailing reorder] event emit failed:', emitErr);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return fail('Not authenticated', 401);
    if (!(await canViewModule(rolesOf(user), 'detailing'))) return fail('No permission to view Command Center jobs', 403);
    if (!(await canReorder(user))) return fail('No permission to reorder slot jobs', 403);

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid payload', 400);
    const body = parsed.data;

    const result = await reorderSlotJobs(await getPool(), body);
    auditMove(user, body, result);
    broadcast(body, result);

    return NextResponse.json({
      success: true,
      data: { date: body.date, slot: body.slot, order: result.order },
      error: null,
    });
  } catch (err) {
    if (err instanceof SlotOrderConflictError) return fail(err.message, 409, { unknownIds: err.unknownIds });
    console.error('[detailing reorder] failed:', err);
    return fail(err instanceof Error ? err.message : 'Failed', 500);
  }
}
