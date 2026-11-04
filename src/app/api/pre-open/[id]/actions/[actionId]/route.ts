import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { ACTION_OP_PERMISSION, actionPatchSchema, type ActionPatchInput } from '@/lib/preopen/actionSchemas';
import { legacyRolesFor, PREOPEN_ACTIONS } from '@/lib/preopen/permissions';
import type { ActionStatus } from '@/lib/preopen/types';
import { requirePrincipalAction } from '@/server/accessControl';
import { moveAction, reopenAction, verifyAction } from '@/server/preopen/actions';
import type { PreopenCheckDetail } from '@/server/preopen/detail';
import { actorOf, fail, invalid, jsonBody, ok, PREOPEN_MODULE, preopenRoute, type StaffActor } from '@/server/preopen/http';

/**
 * PATCH /api/pre-open/[id]/actions/[actionId] { rowVersion, op, note? } — one
 * action op, answered with the fresh detail view (new rowVersion):
 *   start (→ IN_PROGRESS), done (note), reopen-own (→ OPEN): preopen:manage-actions
 *   waive (reason 10–500):                                    preopen:waive-action
 *   verify, qc-reopen (note):                                 preopen:qc-sign
 * The gate admits a holder of any of the three; the op's own action is then
 * required (403 otherwise) before the service runs. A stale rowVersion → 409
 * CONFLICT; verifying an action you completed → 409 SELF_VERIFY (owner
 * decision Q5, no role bypass — enforced by the service).
 */
type Params = { params: Promise<{ id: string; actionId: string }> };

const GATE_ACTIONS = PREOPEN_ACTIONS.filter((a) => Object.values(ACTION_OP_PERMISSION).includes(a));

const MOVE_TO: Readonly<Record<'start' | 'done' | 'reopen-own' | 'waive', ActionStatus>> = {
  start: 'IN_PROGRESS',
  done: 'DONE',
  'reopen-own': 'OPEN',
  waive: 'WAIVED',
};

type Pool = Awaited<ReturnType<typeof getPool>>;

function runOp(pool: Pool, id: string, actionId: string, body: ActionPatchInput, actor: StaffActor): Promise<PreopenCheckDetail> {
  const { rowVersion } = body;
  switch (body.op) {
    case 'verify':
      return verifyAction(pool, id, actionId, { rowVersion }, actor);
    case 'qc-reopen':
      return reopenAction(pool, id, actionId, { rowVersion, note: body.note }, actor);
    case 'done':
    case 'waive':
      return moveAction(pool, id, actionId, { rowVersion, to: MOVE_TO[body.op], note: body.note }, actor, { canWaive: body.op === 'waive' });
    default:
      return moveAction(pool, id, actionId, { rowVersion, to: MOVE_TO[body.op] }, actor, { canWaive: false });
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'action-op', { actions: GATE_ACTIONS, write: true }, async (user) => {
    const { id: rawId, actionId: rawActionId } = await params;
    const id = z.uuid().safeParse(rawId);
    const actionId = z.uuid().safeParse(rawActionId);
    if (!id.success || !actionId.success) return fail(404, 'Not found');
    const parsed = actionPatchSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    const action = ACTION_OP_PERMISSION[parsed.data.op];
    await requirePrincipalAction(user, PREOPEN_MODULE, action, { legacyRoles: legacyRolesFor(action) });
    return ok(await runOp(await getPool(), id.data, actionId.data, parsed.data, actorOf(user)));
  });
}
