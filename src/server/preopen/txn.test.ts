import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  begin: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  getPool: vi.fn(),
  getReadPool: vi.fn(),
  hasSchema: vi.fn(),
  txPools: [] as unknown[],
}));

vi.mock('@/lib/db', () => {
  class Transaction {
    constructor(pool: unknown) { m.txPools.push(pool); }
    begin = m.begin;
    commit = m.commit;
    rollback = m.rollback;
  }
  class Request {
    constructor(readonly tx: unknown) {}
  }
  return { getPool: m.getPool, getReadPool: m.getReadPool, sql: { Transaction, Request } };
});
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));

import { conflict, PreopenError, type PreopenErrorCode } from './errors';
import { inPreopenTransaction, isCheckViolation, isLockContention, isUniqueViolation, requirePreopenSchema } from './txn';

const WRITE_POOL = { name: 'write' };
const READ_POOL = { name: 'read' };
const sqlError = (number: number) => Object.assign(new Error(`sql ${number}`), { number });

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  m.txPools.length = 0;
  m.begin.mockResolvedValue(undefined);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
  m.getPool.mockResolvedValue(WRITE_POOL);
  m.getReadPool.mockResolvedValue(READ_POOL);
  m.hasSchema.mockResolvedValue(true);
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

describe('inPreopenTransaction', () => {
  it('opens on the write pool, hands work a request factory bound to the transaction, and commits', async () => {
    const out = await inPreopenTransaction(async (exec) => {
      const req = exec() as unknown as { tx: unknown };
      expect(req.tx).toBeDefined();
      return 'ok';
    }, 'create');
    expect(out).toBe('ok');
    expect(m.getPool).toHaveBeenCalledTimes(1);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.txPools).toEqual([WRITE_POOL]);
    expect(m.begin).toHaveBeenCalledTimes(1);
    expect(m.commit).toHaveBeenCalledTimes(1);
    expect(m.rollback).not.toHaveBeenCalled();
  });

  it('rolls back and rethrows the original error', async () => {
    const boom = new Error('boom');
    await expect(inPreopenTransaction(async () => { throw boom; }, 'qc-pass')).rejects.toBe(boom);
    expect(m.rollback).toHaveBeenCalledTimes(1);
    expect(m.commit).not.toHaveBeenCalled();
  });

  it.each([1205, 1222])('maps lock contention %i to a BUSY 503', async (n) => {
    const err = await inPreopenTransaction(async () => { throw sqlError(n); }, 'consume').catch((e) => e);
    expect(err).toBeInstanceOf(PreopenError);
    expect(err.code).toBe('BUSY');
    expect(err.status).toBe(503);
    expect(m.rollback).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith('[preopen] consume lock contention:', expect.anything());
  });

  it('reads the error number from originalError.info too', async () => {
    const nested = Object.assign(new Error('deadlock'), { originalError: { info: { number: 1205 } } });
    const err = await inPreopenTransaction(async () => { throw nested; }, 'lapse').catch((e) => e);
    expect(err).toBeInstanceOf(PreopenError);
    expect(err.code).toBe('BUSY');
  });

  it('logs a rollback failure without masking the original error', async () => {
    const boom = new Error('boom');
    const rbErr = new Error('rollback broke');
    m.rollback.mockRejectedValue(rbErr);
    await expect(inPreopenTransaction(async () => { throw boom; }, 'action')).rejects.toBe(boom);
    expect(consoleError).toHaveBeenCalledWith('[preopen] action rollback failed:', rbErr);
  });

  it('a commit failure rolls back and rethrows', async () => {
    const commitErr = new Error('commit failed');
    m.commit.mockRejectedValue(commitErr);
    await expect(inPreopenTransaction(async () => 1, 'create')).rejects.toBe(commitErr);
    expect(m.rollback).toHaveBeenCalledTimes(1);
  });
});

describe('error number classifiers', () => {
  it('isUniqueViolation covers 2601 and 2627 only', () => {
    expect(isUniqueViolation(sqlError(2601))).toBe(true);
    expect(isUniqueViolation(sqlError(2627))).toBe(true);
    expect(isUniqueViolation(sqlError(547))).toBe(false);
    expect(isUniqueViolation(new Error('plain'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });

  it('isCheckViolation covers 547 only', () => {
    expect(isCheckViolation(sqlError(547))).toBe(true);
    expect(isCheckViolation({ originalError: { info: { number: 547 } } })).toBe(true);
    expect(isCheckViolation(sqlError(2627))).toBe(false);
    expect(isCheckViolation(undefined)).toBe(false);
  });

  it('isLockContention covers 1205 and 1222 only', () => {
    expect(isLockContention(sqlError(1205))).toBe(true);
    expect(isLockContention(sqlError(1222))).toBe(true);
    expect(isLockContention(sqlError(2601))).toBe(false);
  });
});

describe('requirePreopenSchema', () => {
  it('passes when the schema is present (probed on the read pool)', async () => {
    await expect(requirePreopenSchema()).resolves.toBeUndefined();
    expect(m.hasSchema).toHaveBeenCalledWith(READ_POOL);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('throws NOT_READY 404 when the schema is absent', async () => {
    m.hasSchema.mockResolvedValue(false);
    const err = await requirePreopenSchema().catch((e) => e);
    expect(err).toBeInstanceOf(PreopenError);
    expect(err.code).toBe('NOT_READY');
    expect(err.status).toBe(404);
  });
});

describe('PreopenError', () => {
  it.each<[PreopenErrorCode, number]>([
    ['NOT_READY', 404],
    ['NOT_FOUND', 404],
    ['INVALID', 400],
    ['CONFLICT', 409],
    ['BAD_STATUS', 409],
    ['SELF_VERIFY', 409],
    ['WORKSHOP_ACTIVE', 409],
    ['NOT_ON_REGISTER', 409],
    ['SEQUENCE_EXHAUSTED', 409],
    ['BUSY', 503],
  ])('%s maps to %i', (code, status) => {
    const err = new PreopenError(code, 'msg');
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('PreopenError');
    expect(err.code).toBe(code);
    expect(err.status).toBe(status);
    expect(err.message).toBe('msg');
  });

  it('carries issues and safe extras', () => {
    const err = new PreopenError('INVALID', 'bad', [{ path: 'note', message: 'too long' }], { jobId: 'j1' });
    expect(err.issues).toEqual([{ path: 'note', message: 'too long' }]);
    expect(err.extra).toEqual({ jobId: 'j1' });
  });

  it('conflict() is a CONFLICT 409 with the reload message', () => {
    const err = conflict();
    expect(err.code).toBe('CONFLICT');
    expect(err.status).toBe(409);
    expect(err.message).toBe('Someone else changed this pre-open check — reload it and try again');
  });
});
