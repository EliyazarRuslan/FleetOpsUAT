import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callsMatching, db, onSql, resetDb, sqlError } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  flag: vi.fn(),
  hasSchema: vi.fn(),
  getPool: vi.fn(),
  getReadPool: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const fake = (await import('../damageBilling/__fixtures__/fakeDb')).dbModule;
  m.getPool.mockImplementation(fake.getPool);
  m.getReadPool.mockImplementation(fake.getReadPool);
  return { ...fake, getPool: m.getPool, getReadPool: m.getReadPool };
});
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));

import { consumePreOpen, lapsePreOpen } from './consume';

const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const LOCK = /SELECT TOP 1 id, ref, status, consumed_at, lapsed_at, consumed_ref/;
const CONSUME = /SET status = 'CONSUMED'/;
const LAPSE = /SET status = 'LAPSED'/;
const EVENT = /INSERT INTO fc_preopen_events/;
const ACTOR = { userId: 7 };

const latest = (over: Record<string, unknown> = {}) => ({
  id: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED', consumed_at: null, lapsed_at: null, consumed_ref: null, ...over,
});
const sqlIndex = (re: RegExp): number => db.calls.findIndex((c) => re.test(c.sql));
const wrote = (): boolean => db.calls.some((c) => /INSERT|UPDATE/.test(c.sql));
const events = () => callsMatching(EVENT).map((c) => c.inputs);

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  resetDb();
  m.flag.mockReturnValue(true);
  m.hasSchema.mockResolvedValue(true);
  onSql(LOCK, [latest()]);
  onSql(CONSUME, [{ n: 1 }]);
  onSql(LAPSE, [{ n: 1 }]);
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

const consume = (over: Record<string, unknown> = {}) =>
  consumePreOpen({ plate: 'SBA1234A', kind: 'RENTAL_CHECK_OUT', ref: 'event:41', actor: ACTOR, ...over } as never);

describe('consumePreOpen — off paths', () => {
  it('flag off: { consumed:false } with no pool call, no probe and no write', async () => {
    m.flag.mockReturnValue(false);
    await expect(consume()).resolves.toEqual({ consumed: false });
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it('schema absent: { consumed:false }, no transaction, nothing written', async () => {
    m.hasSchema.mockResolvedValue(false);
    await expect(consume()).resolves.toEqual({ consumed: false });
    expect(db.begins).toBe(0);
    expect(db.calls).toHaveLength(0);
  });

  it('a blank or null plate: { consumed:false } with no read', async () => {
    await expect(consume({ plate: null })).resolves.toEqual({ consumed: false });
    await expect(consume({ plate: ' - ' })).resolves.toEqual({ consumed: false });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });
});

describe('consumePreOpen — a valid QC pass', () => {
  it('locks the latest check, consumes it and records a CONSUMED event in one transaction', async () => {
    await expect(consume({ plate: ' sba 1234-a ' })).resolves.toEqual({ consumed: true, checkId: CHECK });
    expect(db.begins).toBe(1);
    expect(db.commits).toBe(1);
    expect(db.rollbacks).toBe(0);

    const [lock] = callsMatching(LOCK);
    expect(lock.tx).toBe(true);
    expect(lock.inputs.plate).toBe('SBA1234A');
    expect(lock.sql).toContain('FROM fc_preopen_checks WITH (UPDLOCK, HOLDLOCK)');
    expect(lock.sql).toContain('WHERE vehicle_number = @plate');
    expect(lock.sql).toMatch(/ORDER BY submitted_at DESC/);

    const [update] = callsMatching(CONSUME);
    expect(update.tx).toBe(true);
    expect(update.inputs).toEqual({ id: CHECK, kind: 'RENTAL_CHECK_OUT', ref: 'event:41' });
    expect(update.sql).toContain('consumed_by_kind = @kind, consumed_ref = @ref, consumed_at = GETDATE(), updated_at = GETDATE()');
    expect(update.sql).toContain("WHERE id = @id AND status = 'QC_PASSED' AND consumed_at IS NULL AND lapsed_at IS NULL");
    expect(update.sql).toContain('SELECT @@ROWCOUNT AS n');

    expect(events()).toEqual([expect.objectContaining({
      check_id: CHECK, vehicle_number: 'SBA1234A', kind: 'CONSUMED', from_value: 'QC_PASSED', to_value: 'CONSUMED',
      note: 'RENTAL_CHECK_OUT · event:41', actor_user_id: 7,
    })]);
  });

  it('honours the lock order: check row → update → event', async () => {
    await consume();
    const order = [LOCK, CONSUME, EVENT].map(sqlIndex);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it.each([['EXCHANGE', 'exchange:EX-1'], ['DELIVERED', 'job:abc']])('kind %s is stored as consumed_by_kind', async (kind, ref) => {
    await consume({ kind, ref });
    expect(callsMatching(CONSUME)[0].inputs).toMatchObject({ kind, ref });
  });

  it('clips consumed_ref to 100 characters', async () => {
    await consume({ ref: `job:${'x'.repeat(200)}` });
    expect(callsMatching(CONSUME)[0].inputs.ref).toHaveLength(100);
  });
});

describe('consumePreOpen — idempotent and uncovered handovers', () => {
  it('already CONSUMED by the same ref: a no-op { already:true }', async () => {
    onSql(LOCK, [latest({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:abc' })]);
    await expect(consume({ kind: 'DELIVERED', ref: 'job:abc' })).resolves.toEqual({ consumed: false, already: true });
    expect(wrote()).toBe(false);
  });

  it('CONSUMED by a different ref: a CONSUME_FAILED event in the same transaction, { uncovered:true }', async () => {
    onSql(LOCK, [latest({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'event:40' })]);
    await expect(consume()).resolves.toEqual({ consumed: false, uncovered: true });
    expect(callsMatching(CONSUME)).toHaveLength(0);
    const [failed] = callsMatching(EVENT);
    expect(failed.tx).toBe(true);
    expect(failed.inputs).toMatchObject({
      check_id: CHECK, kind: 'CONSUME_FAILED', from_value: 'CONSUMED',
      note: 'handover event:41 not covered: already consumed by event:40',
    });
    expect(db.commits).toBe(1);
  });

  it('the guard said VALID but the check is no longer consumable: CONSUME_FAILED, { uncovered:true }', async () => {
    onSql(LOCK, [latest({ status: 'LAPSED', lapsed_at: new Date() })]);
    await expect(consume({ guardKind: 'VALID' })).resolves.toEqual({ consumed: false, uncovered: true });
    expect(callsMatching(CONSUME)).toHaveLength(0);
    expect(events()).toEqual([expect.objectContaining({
      check_id: CHECK, kind: 'CONSUME_FAILED', from_value: 'LAPSED',
      note: 'handover event:41 not covered: pre-open POC-2026-00012 is LAPSED',
    })]);
  });

  it.each([
    ['no check', []],
    ['an IN_PREP check', [latest({ status: 'IN_PREP' })]],
    ['a LAPSED check', [latest({ status: 'LAPSED', lapsed_at: new Date() })]],
  ])('a warned handover over %s: a no-op with no write', async (_label, rows) => {
    onSql(LOCK, rows);
    await expect(consume({ guardKind: 'NOT_PASSED' })).resolves.toEqual({ consumed: false });
    expect(wrote()).toBe(false);
  });
});

describe('consumePreOpen — OVERRIDE (open question 13)', () => {
  it.each(['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_FAILED'])('consumes a %s check with from = the old status', async (status) => {
    onSql(LOCK, [latest({ status })]);
    await expect(consume({ kind: 'OVERRIDE' })).resolves.toEqual({ consumed: true, checkId: CHECK });
    const [update] = callsMatching(CONSUME);
    expect(update.inputs).toMatchObject({ id: CHECK, kind: 'OVERRIDE' });
    expect(update.sql).toContain(
      "WHERE id = @id AND status IN ('SUBMITTED','IN_PREP','READY_FOR_QC','QC_FAILED','QC_PASSED') AND consumed_at IS NULL AND lapsed_at IS NULL",
    );
    expect(events()).toEqual([expect.objectContaining({ kind: 'CONSUMED', from_value: status, to_value: 'CONSUMED' })]);
  });

  it('also consumes an unconsumed QC_PASSED check', async () => {
    await expect(consume({ kind: 'OVERRIDE' })).resolves.toEqual({ consumed: true, checkId: CHECK });
  });

  it.each([
    ['MISSING', []],
    ['LAPSED', [latest({ status: 'LAPSED', lapsed_at: new Date() })]],
    ['CONSUMED by another ref', [latest({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'event:1' })]],
  ])('%s: a no-op with no write', async (_label, rows) => {
    onSql(LOCK, rows);
    await expect(consume({ kind: 'OVERRIDE', guardKind: 'USED' })).resolves.toEqual({ consumed: false });
    expect(wrote()).toBe(false);
  });
});

describe('consumePreOpen — never throws', () => {
  it('@@ROWCOUNT ≠ 1: rolls back, logs, writes CONSUME_FAILED outside the transaction', async () => {
    onSql(CONSUME, [{ n: 0 }]);
    await expect(consume()).resolves.toEqual({ consumed: false, error: true });
    expect(db.rollbacks).toBe(1);
    expect(db.commits).toBe(0);
    const [fallback, ...rest] = callsMatching(EVENT);
    expect(rest).toHaveLength(0);
    expect(fallback.tx).toBe(false);
    expect(fallback.inputs).toMatchObject({ check_id: null, vehicle_number: 'SBA1234A', kind: 'CONSUME_FAILED', actor_user_id: 7 });
    expect(String(fallback.inputs.note)).toContain('event:41');
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('[preopen]'), expect.anything());
  });

  it('a lock error and a failing fallback event: still resolves, both logged', async () => {
    onSql(LOCK, new Error('lock read failed'));
    onSql(EVENT, new Error('db down'));
    await expect(consume()).resolves.toEqual({ consumed: false, error: true });
    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenLastCalledWith(expect.stringContaining('[preopen] CONSUME_FAILED event failed'), expect.anything());
  });

  it('lock contention (BUSY) is answered, not thrown', async () => {
    onSql(LOCK, sqlError(1205));
    await expect(consume()).resolves.toEqual({ consumed: false, error: true });
    expect(db.rollbacks).toBe(1);
  });

  it('a failing schema probe: resolves with error', async () => {
    m.hasSchema.mockRejectedValue(new Error('probe failed'));
    await expect(consume()).resolves.toEqual({ consumed: false, error: true });
  });
});

describe('lapsePreOpen', () => {
  const lapse = (over: Record<string, unknown> = {}) =>
    lapsePreOpen({ plate: 'SBA1234A', ref: 'event:55', ...over } as never);

  it('flag off: { lapsed:false } with no pool call', async () => {
    m.flag.mockReturnValue(false);
    await expect(lapse()).resolves.toEqual({ lapsed: false });
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it('schema absent or no plate: { lapsed:false }, nothing written', async () => {
    m.hasSchema.mockResolvedValue(false);
    await expect(lapse()).resolves.toEqual({ lapsed: false });
    await expect(lapse({ plate: '' })).resolves.toEqual({ lapsed: false });
    expect(db.calls).toHaveLength(0);
  });

  it('an unconsumed QC pass: LAPSED with lapsed_at and a LAPSED event (note = ref)', async () => {
    await expect(lapse({ plate: 'sba1234a', actor: { mobileUserId: 'mu-1' } })).resolves.toEqual({ lapsed: true, checkId: CHECK });
    expect(callsMatching(LOCK)[0].inputs.plate).toBe('SBA1234A');
    const [update] = callsMatching(LAPSE);
    expect(update.tx).toBe(true);
    expect(update.inputs).toEqual({ id: CHECK });
    expect(update.sql).toContain('lapsed_at = GETDATE(), updated_at = GETDATE()');
    expect(update.sql).toContain("WHERE id = @id AND status = 'QC_PASSED' AND consumed_at IS NULL AND lapsed_at IS NULL");
    expect(events()).toEqual([expect.objectContaining({
      check_id: CHECK, kind: 'LAPSED', from_value: 'QC_PASSED', to_value: 'LAPSED', note: 'event:55', actor_mobile_user_id: 'mu-1',
    })]);
    expect([LOCK, LAPSE, EVENT].map(sqlIndex)).toEqual([...[LOCK, LAPSE, EVENT].map(sqlIndex)].sort((a, b) => a - b));
  });

  it.each([
    ['no check', []],
    ['IN_PREP', [latest({ status: 'IN_PREP' })]],
    ['CONSUMED', [latest({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'event:1' })]],
    ['LAPSED', [latest({ status: 'LAPSED', lapsed_at: new Date() })]],
  ])('%s: a no-op', async (_label, rows) => {
    onSql(LOCK, rows);
    await expect(lapse()).resolves.toEqual({ lapsed: false });
    expect(wrote()).toBe(false);
  });

  it('never throws: an error is logged and answered { lapsed:false, error:true }', async () => {
    onSql(LAPSE, sqlError(1222));
    await expect(lapse()).resolves.toEqual({ lapsed: false, error: true });
    expect(db.rollbacks).toBe(1);
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('[preopen]'), expect.anything());
  });
});
