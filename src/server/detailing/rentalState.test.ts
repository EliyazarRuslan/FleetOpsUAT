import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ConnectionPool } from 'mssql';

const m = vi.hoisted(() => ({
  recordJobAction: vi.fn(),
  resolveActorName: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: (n?: number) => `NVarChar${n ?? ''}` },
}));
vi.mock('./jobActions', () => ({
  recordJobAction: m.recordJobAction,
  resolveActorName: m.resolveActorName,
}));

import { findRentalLaneJobsByCover, recordRentalStateFlip } from './rentalState';

/** Pool whose single query resolves to `rows`, recording the bound inputs. */
function makePool(rows: unknown[] | Error, inputs: Record<string, unknown> = {}) {
  const client: Record<string, unknown> = {};
  client.input = vi.fn((k: string, _t: unknown, v: unknown) => { inputs[k] = v; return client; });
  client.query = vi.fn(async () => {
    if (rows instanceof Error) throw rows;
    return { recordset: rows };
  });
  return { request: vi.fn(() => client), _inputs: inputs } as unknown as ConnectionPool;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.resolveActorName.mockResolvedValue('Priya Nair');
  m.recordJobAction.mockResolvedValue(undefined);
});

describe('findRentalLaneJobsByCover', () => {
  it('returns the ids of rental-lane jobs carrying the plate', async () => {
    const pool = makePool([{ id: 'job-1' }, { id: 'job-2' }]);
    expect(await findRentalLaneJobsByCover(pool, ' sba1234x ')).toEqual(['job-1', 'job-2']);
  });

  it('normalises the plate before matching', async () => {
    const inputs: Record<string, unknown> = {};
    const pool = makePool([], inputs);
    await findRentalLaneJobsByCover(pool, ' sba1234x ');
    expect(inputs.rv).toBe('SBA1234X');
    // Lane is bound as a parameter too — never interpolated.
    expect(inputs.lane).toBe('RETURNS');
  });

  it('is a no-op for a blank plate — no query at all', async () => {
    const pool = makePool([{ id: 'job-1' }]);
    expect(await findRentalLaneJobsByCover(pool, '   ')).toEqual([]);
    expect(pool.request).not.toHaveBeenCalled();
  });

  it('swallows a failed lookup — history must never break an assign', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pool = makePool(new Error('deadlock'));
    expect(await findRentalLaneJobsByCover(pool, 'SBA1234X')).toEqual([]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('recordRentalStateFlip', () => {
  const base = { plate: 'sba1234x', actorUserId: 7, actorEmail: 'cce@x.com' };

  it('writes one Open → Close row per affected job', async () => {
    await recordRentalStateFlip({ ...base, jobIds: ['job-1', 'job-2'], to: 'CLOSE_RENTAL' });

    expect(m.recordJobAction).toHaveBeenCalledTimes(2);
    expect(m.recordJobAction).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 'job-1',
        action: 'RENTAL_STATE_CHANGED',
        reason: 'Replacement SBA1234X assigned',
        detail: 'Open Rental → Close Rental',
        actorName: 'Priya Nair',
      }),
    );
  });

  it('writes the reverse Close → Open row on unassign', async () => {
    await recordRentalStateFlip({ ...base, jobIds: ['job-1'], to: 'OPEN_RENTAL' });

    expect(m.recordJobAction).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'Replacement SBA1234X removed',
        detail: 'Close Rental → Open Rental',
      }),
    );
  });

  it('does nothing — not even an actor lookup — when no job was affected', async () => {
    await recordRentalStateFlip({ ...base, jobIds: [], to: 'CLOSE_RENTAL' });
    expect(m.recordJobAction).not.toHaveBeenCalled();
    expect(m.resolveActorName).not.toHaveBeenCalled();
  });

  it('swallows a write failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.recordJobAction.mockRejectedValueOnce(new Error('table missing'));
    await expect(
      recordRentalStateFlip({ ...base, jobIds: ['job-1'], to: 'CLOSE_RENTAL' }),
    ).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
