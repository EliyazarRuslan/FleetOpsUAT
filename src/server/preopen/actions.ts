// Prep action service (spec 2026-11-02 §5–§6, plan Task 3.4): add a manual
// action, move an action (start / done / waive / re-open own), QC verify and
// QC re-open. Every write follows the signAssessment concurrency model:
//   1. precheck outside the transaction: header, row version, not terminal;
//   2. inPreopenTransaction: the check row WITH (UPDLOCK, HOLDLOCK), version
//      and status re-checked, then the actions read (lock order check →
//      actions), the action write, the check bump (status recomputed through
//      statusAfterActions; any UPDATE moves row_version, the drawer's single
//      token) and the events — all in the one transaction;
//   3. the fresh detail view read on the pool the caller passed (write pool).
//
// Owner decision Q5 (separation of duties): the user who completed an action
// (done_by_user_id, also stamped on a waive) may not verify it — 409
// SELF_VERIFY, no role bypass. The check runs on the actions read under the lock.
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { sql } from '@/lib/db';
import {
  addActionSchema, moveActionSchema, reopenActionSchema, verifyActionSchema,
  type AddActionInput, type MoveActionInput, type ReopenActionInput, type VerifyActionInput,
} from '@/lib/preopen/actionSchemas';
import { canMoveAction, isTerminalCheckStatus, statusAfterActions } from '@/lib/preopen/lifecycle';
import type { ActionStatus, CheckStatus } from '@/lib/preopen/types';
import { getCheckDetail, type PreopenCheckDetail } from './detail';
import { conflict, PreopenError } from './errors';
import { recordPreopenEvent, type PreopenActor, type PreopenEventInput } from './events';
import { readActions, readHeader, sameVersion, type PreopenActionRow, type PreopenCheckHeader } from './rows';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction, type Exec } from './txn';

type Pool = { request: () => sql.Request };
export interface ActionActor extends PreopenActor { userId: number }

interface Locked {
  exec: Exec;
  header: PreopenCheckHeader;
  actions: PreopenActionRow[];
}

export const SELF_VERIFY_MESSAGE = 'Another QC Lead must verify an action you completed';

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }));
  throw new PreopenError('INVALID', issues[0]?.message ?? 'Invalid request', issues);
}

const badStatus = (message: string): PreopenError => new PreopenError('BAD_STATUS', message);

export function assertOpenCheck(header: PreopenCheckHeader | null, rowVersion: string): PreopenCheckHeader {
  if (!header) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
  if (!sameVersion(header.rowVersion, rowVersion)) throw conflict();
  if (isTerminalCheckStatus(header.status)) throw badStatus(`A ${header.status} check can no longer be changed`);
  return header;
}

/** Precheck → locked re-check → `work` in one transaction → the fresh view. */
async function withLockedCheck(
  pool: Pool, id: string, rowVersion: string, label: string, work: (locked: Locked) => Promise<void>,
): Promise<PreopenCheckDetail> {
  if (!(await hasPreopenQcSchema(pool))) throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
  assertOpenCheck(await readHeader(() => pool.request(), id), rowVersion);
  await inPreopenTransaction(async (exec) => {
    const header = assertOpenCheck(await readHeader(exec, id, true), rowVersion);
    const actions = await readActions(exec, id);
    await work({ exec, header, actions });
  }, label);
  return getCheckDetail(pool, id);
}

function findAction(actions: readonly PreopenActionRow[], actionId: string): PreopenActionRow {
  const action = actions.find((a) => a.id === actionId);
  if (!action) throw new PreopenError('NOT_FOUND', 'Action not found on this check');
  return action;
}

type ActionEvent = Omit<PreopenEventInput, 'checkId' | 'plate'>;

/**
 * After the action write: bump the check (row_version moves) with its
 * recomputed status, then the action's event and STATUS when it changed
 * (UPDATEs first, then the event inserts).
 */
async function finish(exec: Exec, header: PreopenCheckHeader, next: CheckStatus, event: ActionEvent, actor: ActionActor): Promise<void> {
  await exec()
    .input('id', sql.NVarChar(100), header.id)
    .input('status', sql.VarChar(16), next)
    .query('UPDATE fc_preopen_checks SET status = @status, updated_at = GETDATE() WHERE id = @id');
  const at = { checkId: header.id, plate: header.vehicleNumber };
  await recordPreopenEvent(exec, { ...at, ...event }, actor);
  if (next === header.status) return;
  await recordPreopenEvent(exec, { ...at, kind: 'STATUS', from: header.status, to: next }, actor);
}

const withStatus = (actions: readonly PreopenActionRow[], actionId: string, status: ActionStatus): Pick<PreopenActionRow, 'status'>[] =>
  actions.map((a) => ({ status: a.id === actionId ? status : a.status }));

const describeNote = (label: string, note: string | null | undefined): string => (note ? `${label} — ${note}` : label);

// ---------------------------------------------------------------- add

export async function addManualAction(pool: Pool, id: string, input: AddActionInput, actor: ActionActor): Promise<PreopenCheckDetail> {
  const data = parse(addActionSchema, input);
  return withLockedCheck(pool, id, data.rowVersion, 'add-action', async ({ exec, header, actions }) => {
    const sort = actions.length === 0 ? 0 : Math.max(...actions.map((a) => a.sort)) + 1;
    await exec()
      .input('id', sql.NVarChar(100), randomUUID())
      .input('check_id', sql.NVarChar(100), id)
      .input('source', sql.VarChar(10), 'MANUAL')
      .input('category', sql.VarChar(16), data.category)
      .input('label', sql.NVarChar(300), data.label)
      .input('sort', sql.Int, sort)
      .input('created_by', sql.Int, actor.userId)
      .query(`
        INSERT INTO fc_preopen_actions (id, check_id, source, category, label, status, sort, created_by_user_id)
        VALUES (@id, @check_id, @source, @category, @label, 'OPEN', @sort, @created_by)`);
    const next = statusAfterActions(header.status, [...actions, { status: 'OPEN' }]);
    await finish(exec, header, next, { kind: 'ACTION_ADDED', to: data.category, note: data.label }, actor);
  });
}

// ---------------------------------------------------------------- move

interface MoveFields {
  doneNote: string | null;
  waiveReason: string | null;
  doneBy: number | null;
  /** done_at = now (DONE / WAIVED), else cleared. */
  stamp: boolean;
}

/** Pure: the columns an action holds after moving to `to`. Verification is always cleared. */
export function moveFields(to: ActionStatus, note: string | undefined, userId: number): MoveFields {
  if (to === 'DONE') return { doneNote: note ?? null, waiveReason: null, doneBy: userId, stamp: true };
  // The waiver is recorded as the doer, so Q5 also stops them verifying their own waive.
  if (to === 'WAIVED') return { doneNote: null, waiveReason: note ?? null, doneBy: userId, stamp: true };
  return { doneNote: null, waiveReason: null, doneBy: null, stamp: false };
}

async function writeMove(exec: Exec, checkId: string, actionId: string, to: ActionStatus, f: MoveFields): Promise<void> {
  await exec()
    .input('id', sql.NVarChar(100), actionId)
    .input('check_id', sql.NVarChar(100), checkId)
    .input('status', sql.VarChar(12), to)
    .input('done_note', sql.NVarChar(1000), f.doneNote)
    .input('waive_reason', sql.NVarChar(500), f.waiveReason)
    .input('done_by', sql.Int, f.doneBy)
    .input('stamp', sql.Bit, f.stamp)
    .query(`
      UPDATE fc_preopen_actions
      SET status = @status, done_note = @done_note, waive_reason = @waive_reason, done_by_user_id = @done_by,
          done_at = CASE WHEN @stamp = 1 THEN GETDATE() ELSE NULL END,
          verified_by_user_id = NULL, verified_at = NULL, updated_at = GETDATE()
      WHERE id = @id AND check_id = @check_id`);
}

export interface MoveOptions {
  /** The caller holds preopen:waive-action (checked by the route). */
  canWaive: boolean;
}

/** start (→ IN_PROGRESS), done (note), waive (reason + permission), re-open own (→ OPEN). */
export async function moveAction(
  pool: Pool, id: string, actionId: string, input: MoveActionInput, actor: ActionActor, opts: MoveOptions = { canWaive: false },
): Promise<PreopenCheckDetail> {
  const data = parse(moveActionSchema, input);
  if (data.to === 'WAIVED' && !opts.canWaive) throw new AuthError('No permission to waive actions', 403);
  return withLockedCheck(pool, id, data.rowVersion, 'move-action', async ({ exec, header, actions }) => {
    const action = findAction(actions, actionId);
    if (!canMoveAction(action.status, data.to)) throw badStatus(`An action cannot move from ${action.status} to ${data.to}`);
    await writeMove(exec, id, actionId, data.to, moveFields(data.to, data.note, actor.userId));
    await finish(exec, header, statusAfterActions(header.status, withStatus(actions, actionId, data.to)), {
      kind: 'ACTION_STATUS', from: action.status, to: data.to, note: describeNote(action.label, data.note),
    }, actor);
  });
}

// ---------------------------------------------------------------- QC verify / re-open

function assertQcReviewable(header: PreopenCheckHeader, action: PreopenActionRow): void {
  if (header.status !== 'READY_FOR_QC') throw badStatus('Actions are verified only while the check is ready for QC');
  if (action.status !== 'DONE' && action.status !== 'WAIVED') throw badStatus('Only a done or waived action can be reviewed');
}

export async function verifyAction(
  pool: Pool, id: string, actionId: string, input: VerifyActionInput, actor: ActionActor,
): Promise<PreopenCheckDetail> {
  const data = parse(verifyActionSchema, input);
  return withLockedCheck(pool, id, data.rowVersion, 'verify-action', async ({ exec, header, actions }) => {
    const action = findAction(actions, actionId);
    assertQcReviewable(header, action);
    if (action.verifiedAt !== null) throw badStatus('This action is already verified');
    if (action.doneBy !== null && action.doneBy === actor.userId) throw new PreopenError('SELF_VERIFY', SELF_VERIFY_MESSAGE);
    await exec()
      .input('id', sql.NVarChar(100), actionId)
      .input('check_id', sql.NVarChar(100), id)
      .input('verified_by', sql.Int, actor.userId)
      .query(`
        UPDATE fc_preopen_actions SET verified_by_user_id = @verified_by, verified_at = GETDATE(), updated_at = GETDATE()
        WHERE id = @id AND check_id = @check_id`);
    // Verifier (the event actor) and doer both on the trail (owner decision Q5).
    await finish(exec, header, header.status, {
      kind: 'ACTION_VERIFIED', from: action.status, to: 'VERIFIED', note: `${action.label} (done by ${action.doneByName ?? 'unknown'})`,
    }, actor);
  });
}

/** QC sends one action back: → OPEN with the QC note, done and verified cleared, check → IN_PREP. */
export async function reopenAction(
  pool: Pool, id: string, actionId: string, input: ReopenActionInput, actor: ActionActor,
): Promise<PreopenCheckDetail> {
  const data = parse(reopenActionSchema, input);
  return withLockedCheck(pool, id, data.rowVersion, 'reopen-action', async ({ exec, header, actions }) => {
    const action = findAction(actions, actionId);
    assertQcReviewable(header, action);
    await exec()
      .input('id', sql.NVarChar(100), actionId)
      .input('check_id', sql.NVarChar(100), id)
      .input('note', sql.NVarChar(500), data.note)
      .query(`
        UPDATE fc_preopen_actions
        SET status = 'OPEN', assignee_note = @note, done_note = NULL, waive_reason = NULL,
            done_by_user_id = NULL, done_at = NULL, verified_by_user_id = NULL, verified_at = NULL, updated_at = GETDATE()
        WHERE id = @id AND check_id = @check_id`);
    await finish(exec, header, statusAfterActions(header.status, withStatus(actions, actionId, 'OPEN')), {
      kind: 'ACTION_REOPENED', from: action.status, to: 'OPEN', note: describeNote(action.label, data.note),
    }, actor);
  });
}
