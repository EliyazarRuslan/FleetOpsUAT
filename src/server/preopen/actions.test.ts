import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError } from '@/lib/auth';
import { callsMatching, db, onSql, resetDb } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  detail: vi.fn(),
}));

vi.mock('@/lib/db', async () => (await import('../damageBilling/__fixtures__/fakeDb')).dbModule);
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('./detail', () => ({ getCheckDetail: m.detail }));

import { getPool } from '@/lib/db';
import { addManualAction, moveAction, reopenAction, verifyAction } from './actions';
import { PreopenError } from './errors';

const CHECK_ID = '6f1c1d1e-0000-4000-8000-000000000001';
const RV = '0x00000000000007D1';
const STALE = '0x00000000000007D0';
const QC_LEAD = { userId: 9, email: 'qc@example.com', fullName: 'Quinn Lead' };
const CCE = { userId: 5, email: 'cce@example.com', fullName: 'Cee Cee' };

const HEADER = /FROM fc_preopen_checks c/;
const LOCKED_HEADER = /FROM fc_preopen_checks c WITH \(UPDLOCK, HOLDLOCK\)/;
const ACTIONS = /FROM fc_preopen_actions a/;
const INSERT_ACTION = /INSERT INTO fc_preopen_actions/;
const UPDATE_ACTION = /UPDATE fc_preopen_actions/;
const BUMP_CHECK = /UPDATE fc_preopen_checks/;
const EVENT = /INSERT INTO fc_preopen_events/;
const WRITES = /INSERT|UPDATE/;

const headerRow = (over: Record<string, unknown> = {}) => ({
  id: CHECK_ID, ref: 'POC-2026-00012', voucher_id: 42, condition_id: 'cond-1', vehicle_number: 'SBZ1234A',
  status: 'IN_PREP', submitted_by: 'mu-7', submitted_by_name: 'Field Ong', submitted_at: new Date('2026-11-04T09:30:00Z'),
  qc_signed_by_user_id: null, qc_signed_by_name: null, qc_signed_at: null, qc_note: null, qc_pdf_url: null,
  suggested_status: null, confirmed_status: null, consumed_by_kind: null, consumed_ref: null, consumed_at: null,
  lapsed_at: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: new Date('2026-11-04T10:00:00Z'),
  row_version: RV, ...over,
});

const actionRow = (over: Record<string, unknown> = {}) => ({
  id: 'a-1', check_id: CHECK_ID, source: 'DERIVED', category: 'KIT', label: 'Jack missing', field_ref: 'field:kit.jack',
  mark_ids: '[]', status: 'OPEN', assignee_note: null, done_note: null, waive_reason: null,
  done_by_user_id: null, done_by_name: null, done_at: null,
  verified_by_user_id: null, verified_by_name: null, verified_at: null, workshop_job_id: null, sort: 0,
  created_by_user_id: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: null,
  ...over,
});

const DONE = { status: 'DONE', done_note: 'Replaced', done_by_user_id: CCE.userId, done_by_name: 'Cee Cee', done_at: new Date('2026-11-04T11:00:00Z') };

function given(header: Record<string, unknown>, actions: Record<string, unknown>[]): void {
  onSql(HEADER, [headerRow(header)]);
  onSql(ACTIONS, actions.map((a) => actionRow(a)));
}

const kinds = (): unknown[] => callsMatching(EVENT).map((c) => c.inputs.kind);
const wrote = (): boolean => db.calls.some((c) => WRITES.test(c.sql));
const firstIndex = (re: RegExp): number => db.calls.findIndex((c) => re.test(c.sql));

async function rejects(p: Promise<unknown>, code: string): Promise<PreopenError> {
  const error = await p.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(PreopenError);
  expect((error as PreopenError).code).toBe(code);
  return error as PreopenError;
}

let pool: Awaited<ReturnType<typeof getPool>>;

beforeEach(async () => {
  vi.clearAllMocks();
  resetDb();
  m.hasSchema.mockResolvedValue(true);
  m.detail.mockImplementation(async (_pool: unknown, id: string) => ({ id, fresh: true }));
  pool = await getPool();
});

describe('addManualAction', () => {
  it('adds a MANUAL OPEN action at max sort + 1, recomputes the status and writes both events in the transaction', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', sort: 0, ...DONE }, { id: 'a-2', sort: 3, ...DONE }]);
    const view = await addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'INTERIOR', label: '  Deep clean seats  ' }, CCE);

    const insert = callsMatching(INSERT_ACTION)[0];
    expect(insert.tx).toBe(true);
    expect(insert.inputs).toMatchObject({
      check_id: CHECK_ID, source: 'MANUAL', category: 'INTERIOR', label: 'Deep clean seats', sort: 4, created_by: CCE.userId,
    });
    expect(insert.sql).toMatch(/'OPEN'/);
    const bump = callsMatching(BUMP_CHECK)[0];
    expect(bump.tx).toBe(true);
    expect(bump.inputs).toMatchObject({ id: CHECK_ID, status: 'IN_PREP' });
    expect(kinds()).toEqual(['ACTION_ADDED', 'STATUS']);
    const status = callsMatching(EVENT)[1].inputs;
    expect(status).toMatchObject({ from_value: 'READY_FOR_QC', to_value: 'IN_PREP', actor_user_id: CCE.userId });
    expect(callsMatching(EVENT).every((c) => c.tx)).toBe(true);
    expect(db.commits).toBe(1);
    expect(view).toEqual({ id: CHECK_ID, fresh: true });
  });

  it('writes no STATUS event when the check status does not change', async () => {
    given({ status: 'IN_PREP' }, [{ id: 'a-1', status: 'OPEN' }]);
    await addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: 'Wash' }, CCE);
    expect(kinds()).toEqual(['ACTION_ADDED']);
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('IN_PREP');
  });

  it('starts the sort at 0 on a check with no actions', async () => {
    given({ status: 'QC_FAILED' }, []);
    await addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: 'Wash' }, CCE);
    expect(callsMatching(INSERT_ACTION)[0].inputs.sort).toBe(0);
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('IN_PREP');
  });

  it('refuses a blank label or an unknown category before any read', async () => {
    given({}, []);
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: '   ' }, CCE), 'INVALID');
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'NOPE' as never, label: 'x' }, CCE), 'INVALID');
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: 'bad', category: 'OTHER', label: 'x' }, CCE), 'INVALID');
    expect(db.calls).toHaveLength(0);
  });

  it('refuses a terminal check with BAD_STATUS and writes nothing', async () => {
    given({ status: 'QC_PASSED' }, []);
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: 'Wash' }, CCE), 'BAD_STATUS');
    expect(wrote()).toBe(false);
    expect(db.begins).toBe(0);
  });

  it('answers NOT_FOUND for an unknown check', async () => {
    onSql(HEADER, []);
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: 'Wash' }, CCE), 'NOT_FOUND');
    expect(wrote()).toBe(false);
  });

  it('answers NOT_READY when the schema is absent, before any read', async () => {
    m.hasSchema.mockResolvedValue(false);
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: 'Wash' }, CCE), 'NOT_READY');
    expect(db.calls).toHaveLength(0);
  });
});

describe('moveAction', () => {
  it('DONE needs a note and stamps done_by / done_at; the last open action makes the check READY_FOR_QC', async () => {
    given({ status: 'IN_PREP' }, [{ id: 'a-1', status: 'IN_PROGRESS' }, { id: 'a-2', ...DONE }]);
    await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'DONE', note: ' Fitted new jack ' }, CCE);

    const update = callsMatching(UPDATE_ACTION)[0];
    expect(update.tx).toBe(true);
    expect(update.inputs).toMatchObject({
      id: 'a-1', check_id: CHECK_ID, status: 'DONE', done_note: 'Fitted new jack', waive_reason: null, done_by: CCE.userId, stamp: true,
    });
    expect(update.sql).toMatch(/verified_by_user_id = NULL/);
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('READY_FOR_QC');
    expect(kinds()).toEqual(['ACTION_STATUS', 'STATUS']);
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ from_value: 'IN_PROGRESS', to_value: 'DONE' });
  });

  it('refuses DONE without a note or with a note over 1000 characters', async () => {
    given({}, [{ id: 'a-1' }]);
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'DONE' }, CCE), 'INVALID');
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'DONE', note: '  ' }, CCE), 'INVALID');
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'DONE', note: 'x'.repeat(1001) }, CCE), 'INVALID');
    expect(db.calls).toHaveLength(0);
  });

  it('WAIVED needs a 10–500 character reason and the waive permission', async () => {
    given({}, [{ id: 'a-1' }]);
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'WAIVED', note: 'too short' }, CCE, { canWaive: true }), 'INVALID');
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'WAIVED', note: 'x'.repeat(501) }, CCE, { canWaive: true }), 'INVALID');
    const denied = await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'WAIVED', note: 'Customer accepted as is' }, CCE)
      .then(() => null, (e: unknown) => e);
    expect(denied).toBeInstanceOf(AuthError);
    expect((denied as AuthError).status).toBe(403);
    expect(wrote()).toBe(false);
  });

  it('WAIVED stores the reason and records the waiver as the doer', async () => {
    given({ status: 'IN_PREP' }, [{ id: 'a-1' }]);
    await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'WAIVED', note: 'Customer accepted as is' }, CCE, { canWaive: true });
    expect(callsMatching(UPDATE_ACTION)[0].inputs).toMatchObject({
      status: 'WAIVED', waive_reason: 'Customer accepted as is', done_note: null, done_by: CCE.userId, stamp: true,
    });
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('READY_FOR_QC');
  });

  it('start (OPEN → IN_PROGRESS) keeps the check in prep and stamps no doer', async () => {
    given({ status: 'SUBMITTED' }, [{ id: 'a-1' }]);
    await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'IN_PROGRESS' }, CCE);
    expect(callsMatching(UPDATE_ACTION)[0].inputs).toMatchObject({ status: 'IN_PROGRESS', done_by: null, stamp: false });
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('IN_PREP');
    expect(kinds()).toEqual(['ACTION_STATUS', 'STATUS']);
  });

  it('OPEN from DONE clears done, waive and verified and sends the check back to prep', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE, verified_by_user_id: 9, verified_at: new Date() }]);
    await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'OPEN' }, CCE);
    const update = callsMatching(UPDATE_ACTION)[0];
    expect(update.inputs).toMatchObject({ status: 'OPEN', done_note: null, waive_reason: null, done_by: null, stamp: false });
    expect(update.sql).toMatch(/verified_by_user_id = NULL, verified_at = NULL/);
    expect(update.sql).toMatch(/done_at = CASE WHEN @stamp = 1 THEN GETDATE\(\) ELSE NULL END/);
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('IN_PREP');
  });

  it('refuses an illegal transition with BAD_STATUS and writes nothing', async () => {
    given({}, [{ id: 'a-1', ...DONE }]);
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'IN_PROGRESS' }, CCE), 'BAD_STATUS');
    expect(wrote()).toBe(false);
    expect(db.rollbacks).toBe(1);
  });

  it('refuses a move on a terminal check with BAD_STATUS', async () => {
    given({ status: 'CONSUMED' }, [{ id: 'a-1' }]);
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'IN_PROGRESS' }, CCE), 'BAD_STATUS');
    expect(wrote()).toBe(false);
  });

  it('answers NOT_FOUND for an action of another check', async () => {
    given({}, [{ id: 'a-1' }]);
    await rejects(moveAction(pool as never, CHECK_ID, 'a-9', { rowVersion: RV, to: 'IN_PROGRESS' }, CCE), 'NOT_FOUND');
    expect(wrote()).toBe(false);
  });
});

describe('verifyAction', () => {
  it('verifies a DONE action while READY_FOR_QC and records verifier and doer on the event', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE }]);
    await verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD);
    const update = callsMatching(UPDATE_ACTION)[0];
    expect(update.tx).toBe(true);
    expect(update.inputs).toMatchObject({ id: 'a-1', check_id: CHECK_ID, verified_by: QC_LEAD.userId });
    expect(update.sql).toMatch(/verified_at = GETDATE\(\)/);
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('READY_FOR_QC');
    expect(kinds()).toEqual(['ACTION_VERIFIED']);
    const event = callsMatching(EVENT)[0].inputs;
    expect(event).toMatchObject({ actor_user_id: QC_LEAD.userId, from_value: 'DONE', to_value: 'VERIFIED' });
    expect(String(event.note)).toMatch(/Jack missing.*Cee Cee/);
  });

  it('verifies a WAIVED action', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', status: 'WAIVED', waive_reason: 'Customer accepted as is', done_by_user_id: 6, done_by_name: 'Manny' }]);
    await verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD);
    expect(kinds()).toEqual(['ACTION_VERIFIED']);
  });

  it('refuses outside READY_FOR_QC, on an open action, or when already verified', async () => {
    given({ status: 'IN_PREP' }, [{ id: 'a-1', ...DONE }]);
    await rejects(verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD), 'BAD_STATUS');
    resetDb();
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', status: 'OPEN' }]);
    await rejects(verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD), 'BAD_STATUS');
    resetDb();
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE, verified_by_user_id: 7, verified_at: new Date() }]);
    await rejects(verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD), 'BAD_STATUS');
    expect(wrote()).toBe(false);
  });

  it('refuses to let the doer verify their own action (owner decision Q5): 409 SELF_VERIFY, nothing written', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE, done_by_user_id: QC_LEAD.userId }]);
    const error = await rejects(verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD), 'SELF_VERIFY');
    expect(error.status).toBe(409);
    expect(error.message).toBe('Another QC Lead must verify an action you completed');
    expect(wrote()).toBe(false);
    expect(db.commits).toBe(0);
  });

  it('judges the doer from the actions read under the check lock, not from a stale read', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE, done_by_user_id: QC_LEAD.userId }]);
    await rejects(verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD), 'SELF_VERIFY');
    const actionReads = callsMatching(ACTIONS);
    expect(actionReads.length).toBeGreaterThan(0);
    expect(actionReads.every((c) => c.tx)).toBe(true);
    expect(db.rollbacks).toBe(1);
  });
});

describe('reopenAction (QC re-open)', () => {
  it('re-opens a DONE action with the note as assignee_note, clears done and verified, check → IN_PREP', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE, verified_by_user_id: 9, verified_at: new Date() }, { id: 'a-2', ...DONE }]);
    await reopenAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, note: ' Jack is the wrong size ' }, QC_LEAD);
    const update = callsMatching(UPDATE_ACTION)[0];
    expect(update.inputs).toMatchObject({ id: 'a-1', check_id: CHECK_ID, note: 'Jack is the wrong size' });
    expect(update.sql).toMatch(/status = 'OPEN'/);
    expect(update.sql).toMatch(/assignee_note = @note/);
    expect(update.sql).toMatch(/done_by_user_id = NULL, done_at = NULL/);
    expect(update.sql).toMatch(/verified_by_user_id = NULL, verified_at = NULL/);
    expect(callsMatching(BUMP_CHECK)[0].inputs.status).toBe('IN_PREP');
    expect(kinds()).toEqual(['ACTION_REOPENED', 'STATUS']);
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ from_value: 'DONE', to_value: 'OPEN', actor_user_id: QC_LEAD.userId });
  });

  it('needs a note (1–500) and a READY_FOR_QC check with a DONE or WAIVED action', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE }]);
    await rejects(reopenAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, note: ' ' }, QC_LEAD), 'INVALID');
    await rejects(reopenAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, note: 'x'.repeat(501) }, QC_LEAD), 'INVALID');
    resetDb();
    given({ status: 'IN_PREP' }, [{ id: 'a-1', ...DONE }]);
    await rejects(reopenAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, note: 'Redo' }, QC_LEAD), 'BAD_STATUS');
    resetDb();
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', status: 'IN_PROGRESS' }]);
    await rejects(reopenAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, note: 'Redo' }, QC_LEAD), 'BAD_STATUS');
    expect(wrote()).toBe(false);
  });
});

describe('concurrency', () => {
  it('a stale rowVersion is a CONFLICT before the transaction, with no write', async () => {
    given({}, [{ id: 'a-1' }]);
    await rejects(moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: STALE, to: 'IN_PROGRESS' }, CCE), 'CONFLICT');
    expect(db.begins).toBe(0);
    expect(wrote()).toBe(false);
  });

  it('a version that moved between the precheck and the lock is a CONFLICT, rolled back, with no write', async () => {
    given({}, [{ id: 'a-1' }]);
    onSql(LOCKED_HEADER, [headerRow({ row_version: '0x00000000000007D2' })]);
    await rejects(addManualAction(pool as never, CHECK_ID, { rowVersion: RV, category: 'OTHER', label: 'Wash' }, CCE), 'CONFLICT');
    expect(db.begins).toBe(1);
    expect(db.rollbacks).toBe(1);
    expect(wrote()).toBe(false);
  });

  it('compares the row version case-insensitively', async () => {
    given({}, [{ id: 'a-1' }]);
    await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV.toLowerCase(), to: 'IN_PROGRESS' }, CCE);
    expect(callsMatching(UPDATE_ACTION)).toHaveLength(1);
  });

  it('takes the check lock before reading or writing any action (lock order check → actions)', async () => {
    given({ status: 'READY_FOR_QC' }, [{ id: 'a-1', ...DONE }]);
    await verifyAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV }, QC_LEAD);
    const lock = firstIndex(LOCKED_HEADER);
    expect(db.calls[lock].tx).toBe(true);
    const txActionRead = db.calls.findIndex((c) => c.tx && ACTIONS.test(c.sql));
    expect(lock).toBeLessThan(txActionRead);
    expect(lock).toBeLessThan(firstIndex(UPDATE_ACTION));
    expect(firstIndex(UPDATE_ACTION)).toBeLessThan(firstIndex(BUMP_CHECK));
    expect(firstIndex(BUMP_CHECK)).toBeLessThan(firstIndex(EVENT));
  });

  it('returns the fresh view read on the pool it was given', async () => {
    given({}, [{ id: 'a-1' }]);
    await moveAction(pool as never, CHECK_ID, 'a-1', { rowVersion: RV, to: 'IN_PROGRESS' }, CCE);
    expect(m.detail).toHaveBeenCalledWith(pool, CHECK_ID);
  });
});
