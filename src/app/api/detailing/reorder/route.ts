import { NextRequest, NextResponse } from 'next/server';
import { rolesOf, type AuthUser } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import { getPool } from '@/lib/db';
import { canEditField, canViewModule } from '@/server/fieldPermissions';
import { logActionAudit } from '@/server/audit';
import { pushJobUpdated } from '@/server/events';
import { reorderSlotJobs, SlotOrderConflictError } from '@/server/detailing/slotOrder';
import { LaneRankUnavailableError, reorderLaneSection } from '@/server/detailing/laneOrder';
import { reorderSlotLabel } from '@/lib/slotReorder';
import { LANE_SECTION_LABELS } from '@/lib/laneOrder';
import { todaySg } from '@/lib/sgTime';
import { parseReorderBody, type ReorderBody } from './schema';

/**
 * PATCH /api/detailing/reorder — set the run order so every CCE sees the
 * same sequence. Two bodies:
 *
 * Timed slot (per date, fc_detailing_jobs.slot_order):
 *   { date: 'YYYY-MM-DD', slot: '0930' | '1130' | '1330',
 *     orderedIds: string[], movedId?: string }
 * Cross-day section (fc_detailing_jobs.lane_rank):
 *   { section: 'READY_RETURN' | 'WAITLIST' | 'OPEN_RENTAL' | 'CLOSE_RENTAL'
 *              | 'SAFEKEEPING' | 'TEST_DRIVE' | 'BREAKDOWN',
 *     date?: 'YYYY-MM-DD',   // the board the CCE sees (default: today, SGT)
 *     orderedIds: string[],  // the section's jobs (or one page of them) in the new order
 *     movedId?: string }     // the job the CCE moved — audited
 *
 * 200 { success, data: { date, slot | section, order } } · 400 invalid body ·
 * 403 no permission · 409 an id is no longer in that slot / section
 * ({ unknownIds }) · 503 the lane_rank column is missing and cannot be added.
 */

interface Outcome {
  order: string[];
  previous: string[];
}

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, data: null, error, ...extra }, { status });

/**
 * Run order is a planner edit: a dedicated `slotOrder` grant, or — so the
 * feature works before an admin grants the new key — the existing Time Slot
 * grant (whoever may move a job between lanes may sequence it within one).
 */
async function canReorder(user: AuthUser): Promise<boolean> {
  const roles = rolesOf(user);
  if (roles.includes('super_admin')) return true;
  if (await canEditField(roles, 'detailing', 'slotOrder')) return true;
  return canEditField(roles, 'detailing', 'timeSlot');
}

const boardDate = (body: ReorderBody): string => body.date ?? todaySg();

function whereLabel(body: ReorderBody): string {
  return body.kind === 'slot'
    ? `${reorderSlotLabel(body.slot)} on ${body.date}`
    : LANE_SECTION_LABELS[body.section];
}

/** One history line on the job the CCE actually moved. Best-effort. */
function auditMove(user: AuthUser, body: ReorderBody, result: Outcome): void {
  if (!body.movedId) return;
  const from = result.previous.indexOf(body.movedId) + 1;
  const to = result.order.indexOf(body.movedId) + 1;
  if (from === to) return;
  logActionAudit(user, {
    action: 'UPDATE',
    module: 'detailing',
    recordTable: 'fc_detailing_jobs',
    recordId: body.movedId,
    fieldName: body.kind === 'slot' ? 'slotOrder' : 'laneRank',
    oldValue: String(from),
    newValue: String(to),
    summary: `Run order in ${whereLabel(body)}: position ${from} → ${to} of ${result.order.length}`,
  }).catch((e) => console.error('[detailing reorder] audit failed:', e));
}

/** Other CCEs' boards refetch on job:updated. Best-effort. */
function broadcast(body: ReorderBody, result: Outcome): void {
  try {
    pushJobUpdated({ id: body.movedId ?? result.order[0] });
  } catch (emitErr) {
    console.error('[detailing reorder] event emit failed:', emitErr);
  }
}

async function applyOrder(body: ReorderBody): Promise<Outcome> {
  const pool = await getPool();
  const { orderedIds, movedId } = body;
  if (body.kind === 'slot') return reorderSlotJobs(pool, { date: body.date, slot: body.slot, orderedIds, movedId });
  return reorderLaneSection(pool, { section: body.section, date: boardDate(body), orderedIds });
}

function responseData(body: ReorderBody, order: string[]) {
  return body.kind === 'slot'
    ? { date: body.date, slot: body.slot, order }
    : { date: boardDate(body), section: body.section, order };
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return fail('Not authenticated', 401);
    if (!(await canViewModule(rolesOf(user), 'detailing'))) return fail('No permission to view Command Center jobs', 403);
    if (!(await canReorder(user))) return fail('No permission to reorder slot jobs', 403);

    const parsed = parseReorderBody(await request.json().catch(() => null));
    if (!parsed.ok) return fail(parsed.error, 400);
    const body = parsed.body;

    const result = await applyOrder(body);
    auditMove(user, body, result);
    broadcast(body, result);

    return NextResponse.json({ success: true, data: responseData(body, result.order), error: null });
  } catch (err) {
    if (err instanceof SlotOrderConflictError) return fail(err.message, 409, { unknownIds: err.unknownIds });
    if (err instanceof LaneRankUnavailableError) return fail(err.message, 503);
    console.error('[detailing reorder] failed:', err);
    return fail(err instanceof Error ? err.message : 'Failed', 500);
  }
}
