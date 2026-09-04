/**
 * /api/breakdown-roster/adjustments — signed per-person per-month corrections.
 *   GET    ?month           (view)
 *   POST   { periodMonth, userId, amount, reason }   (action `adjust`, sensitive)
 *   DELETE ?id              (action `adjust`)
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleAction, requireModuleView } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { pushTimesheetUpdated } from '@/server/events';
import { addAdjustment, deleteAdjustment, listAdjustments } from '@/server/breakdownRoster/adjustments';
import { MODULE, VIEW_ROLES, WRITE_ROLES, badRequest, crewUserId, fail, invalid, monthKey, ok } from '../_shared';

const TABLE = 'fc_breakdown_roster_adjustments';

const createSchema = z.object({
  periodMonth: monthKey,
  userId: crewUserId,
  amount: z
    .number()
    .multipleOf(0.01, 'Amount must have at most 2 decimals')
    .refine((n) => n !== 0, { message: 'Amount cannot be zero' }),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(300),
});

const idSchema = z.coerce.number().int().positive();

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, MODULE, { legacyRoles: VIEW_ROLES });
    const parsed = monthKey.safeParse(new URL(request.url).searchParams.get('month'));
    if (!parsed.success) return invalid(parsed.error);
    return ok(await listAdjustments(parsed.data));
  } catch (err) {
    return fail('adjustments GET', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, MODULE, 'adjust', { legacyRoles: WRITE_ROLES });
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error);

    const created = await addAdjustment({ ...parsed.data, byUserId: user.userId });
    await logActionAudit(user, {
      action: 'CREATE',
      module: MODULE,
      recordTable: TABLE,
      recordId: String(created.id),
      newValue: JSON.stringify(parsed.data),
      summary: `Adjustment ${created.amount >= 0 ? '+' : ''}${created.amount.toFixed(2)} for ${created.periodMonth}: ${created.reason}`,
    });
    pushTimesheetUpdated({ email: null, month: created.periodMonth });
    return ok(created, 201);
  } catch (err) {
    return fail('adjustments POST', err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, MODULE, 'adjust', { legacyRoles: WRITE_ROLES });
    const parsed = idSchema.safeParse(new URL(request.url).searchParams.get('id'));
    if (!parsed.success) return badRequest('id must be a positive integer');

    const removed = await deleteAdjustment(parsed.data);
    if (!removed) return badRequest('Adjustment not found');
    await logActionAudit(user, {
      action: 'DELETE',
      module: MODULE,
      recordTable: TABLE,
      recordId: String(removed.id),
      oldValue: JSON.stringify(removed),
      summary: `Adjustment removed: ${removed.amount.toFixed(2)} for ${removed.periodMonth}`,
    });
    pushTimesheetUpdated({ email: null, month: removed.periodMonth });
    return ok({ id: removed.id });
  } catch (err) {
    return fail('adjustments DELETE', err);
  }
}
