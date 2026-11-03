import { describe, it, expect, vi, beforeEach } from 'vitest';

interface Call { query: string; inputs: Record<string, unknown> }

const m = vi.hoisted(() => ({
  calls: [] as { query: string; inputs: Record<string, unknown> }[],
  locked: [] as { id: string }[],
  failWrite: false,
  begin: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction {
    begin = m.begin;
    commit = m.commit;
    rollback = m.rollback;
  }
  class Request {
    private inputs: Record<string, unknown> = {};
    input(name: string, _type: unknown, value: unknown) { this.inputs[name] = value; return this; }
    async query(query: string) {
      m.calls.push({ query, inputs: this.inputs });
      if (query.includes('UPDLOCK')) return { recordset: m.locked };
      if (m.failWrite) throw new Error('write failed');
      return { recordset: [] };
    }
  }
  const type = () => 'type';
  return { sql: { Transaction, Request, VarChar: type } };
});

import {
  appendSlotOrderSql,
  reorderSlotJobs,
  slotOrderOnMoveClause,
  SlotOrderConflictError,
  SLOT_ORDER_BY,
} from './slotOrder';

const pool = {} as never;
const INPUT = { date: '2026-10-13', slot: '0930', orderedIds: ['c', 'a'] };

beforeEach(() => {
  m.calls.length = 0;
  m.locked = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  m.failWrite = false;
  vi.clearAllMocks();
  m.begin.mockResolvedValue(undefined);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

const update = (): Call | undefined => m.calls.find((c) => c.query.includes('UPDATE j SET'));

describe('reorderSlotJobs', () => {
  it('locks the on-board jobs of the slot in board order', async () => {
    await reorderSlotJobs(pool, INPUT);
    const lock = m.calls[0];
    expect(lock.query).toContain('WITH (UPDLOCK, HOLDLOCK)');
    expect(lock.query).toContain("NOT IN ('COMPLETED', 'READY_RETURN', 'CANCELLED')");
    expect(lock.query).toContain(`ORDER BY ${SLOT_ORDER_BY}`);
    expect(lock.inputs).toEqual({ date: '2026-10-13', slot: '0930' });
  });

  it('merges a subset into its positions and renumbers the whole slot 1..n', async () => {
    const result = await reorderSlotJobs(pool, INPUT);
    expect(result).toEqual({ order: ['c', 'b', 'a'], previous: ['a', 'b', 'c'] });
    const write = update();
    expect(write?.query).toContain('(@id0, 1), (@id1, 2), (@id2, 3)');
    expect(write?.query).toContain('WHERE j.job_date = @date AND j.time_slot = @slot');
    expect(write?.inputs).toMatchObject({ id0: 'c', id1: 'b', id2: 'a', date: '2026-10-13', slot: '0930' });
    expect(m.commit).toHaveBeenCalledTimes(1);
    expect(m.rollback).not.toHaveBeenCalled();
  });

  it('rejects ids that are not on-board in that slot, writing nothing', async () => {
    await expect(reorderSlotJobs(pool, { ...INPUT, orderedIds: ['a', 'gone'] })).rejects.toBeInstanceOf(SlotOrderConflictError);
    expect(update()).toBeUndefined();
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.rollback).toHaveBeenCalledTimes(1);
  });

  it('rolls back when the write fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.failWrite = true;
    await expect(reorderSlotJobs(pool, INPUT)).rejects.toThrow('write failed');
    expect(m.rollback).toHaveBeenCalledTimes(1);
    expect(m.commit).not.toHaveBeenCalled();
  });
});

describe('SlotOrderConflictError', () => {
  it('words single and plural conflicts', () => {
    expect(new SlotOrderConflictError(['a']).message).toMatch(/^One of these jobs/);
    expect(new SlotOrderConflictError(['a', 'b']).message).toMatch(/^2 of these jobs/);
  });
});

describe('append-at-end SQL', () => {
  it('correlates to the outer row and excludes it', () => {
    const sqlText = appendSlotOrderSql('@to', 'fc_detailing_jobs.time_slot');
    expect(sqlText).toBe(
      '(SELECT ISNULL(MAX(o.slot_order), 0) + 1 FROM fc_detailing_jobs o WHERE o.job_date = @to AND o.time_slot = fc_detailing_jobs.time_slot AND o.id <> fc_detailing_jobs.id)',
    );
  });

  it('keeps the position unless the date or slot really changes', () => {
    const both = slotOrderOnMoveClause('p0', 'p1');
    expect(both).toMatch(/^slot_order = CASE WHEN fc_detailing_jobs\.job_date = CONVERT\(date, @p0\) AND ISNULL\(fc_detailing_jobs\.time_slot, ''\) = ISNULL\(@p1, ''\) THEN fc_detailing_jobs\.slot_order ELSE/);
    expect(both).toContain('o.job_date = CONVERT(date, @p0) AND o.time_slot = @p1');
  });

  it('falls back to the current date or slot when only one changes', () => {
    expect(slotOrderOnMoveClause(undefined, 'p3')).toContain('o.job_date = fc_detailing_jobs.job_date AND o.time_slot = @p3');
    expect(slotOrderOnMoveClause('p2')).toContain('o.job_date = CONVERT(date, @p2) AND o.time_slot = fc_detailing_jobs.time_slot');
  });
});
