import { describe, it, expect, vi, beforeEach } from 'vitest';

interface Call { query: string; inputs: Record<string, unknown> }

const m = vi.hoisted(() => ({
  calls: [] as { query: string; inputs: Record<string, unknown> }[],
  locked: [] as { id: string; in_view: number }[],
  failWrite: false,
  ensure: vi.fn(async () => true),
  known: vi.fn(() => true),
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
vi.mock('./laneRankColumn', () => ({ ensureLaneRankColumn: m.ensure, laneRankColumnKnown: m.known }));

import {
  LaneOrderConflictError,
  LaneRankUnavailableError,
  laneOrderBy,
  laneRankMoveSet,
  laneRankMoveSetIfKnown,
  laneRankOnMoveClause,
  reorderLaneSection,
  SECTION_SPECS,
} from './laneOrder';
import { SlotOrderConflictError } from './slotOrder';

const pool = {} as never;
const inView = (...ids: string[]) => ids.map((id) => ({ id, in_view: 1 }));

beforeEach(() => {
  m.calls.length = 0;
  m.locked = inView('a', 'b', 'c');
  m.failWrite = false;
  vi.clearAllMocks();
  m.ensure.mockResolvedValue(true);
  m.known.mockReturnValue(true);
  m.begin.mockResolvedValue(undefined);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

const writes = (): Call[] => m.calls.filter((c) => c.query.includes('UPDATE j SET j.lane_rank'));

describe('reorderLaneSection', () => {
  it('locks the whole section, ranked first, with the board date bound', async () => {
    await reorderLaneSection(pool, { section: 'TEST_DRIVE', date: '2026-10-13', orderedIds: ['c', 'a'] });
    const lock = m.calls[0];
    expect(lock.query).toContain('WITH (UPDLOCK, HOLDLOCK)');
    expect(lock.query).toContain("j.time_slot = 'TEST_DRIVE'");
    expect(lock.query).toContain('CASE WHEN j.job_date <= @date THEN 1 ELSE 0 END AS in_view');
    expect(lock.query).toContain('ORDER BY CASE WHEN j.lane_rank IS NULL THEN 1 ELSE 0 END, j.lane_rank, j.slot_order, j.created_at, j.id');
    expect(lock.inputs).toEqual({ date: '2026-10-13' });
  });

  it('writes ranks 1..n for the whole section, a subset taking its own positions', async () => {
    m.locked = [...inView('a', 'b', 'c'), { id: 'future', in_view: 0 }];
    const result = await reorderLaneSection(pool, { section: 'WAITLIST', date: '2026-10-13', orderedIds: ['c', 'a'] });
    expect(result).toEqual({ order: ['c', 'b', 'a', 'future'], previous: ['a', 'b', 'c', 'future'] });
    const [write] = writes();
    expect(write.query).toContain('(@id0, 1), (@id1, 2), (@id2, 3), (@id3, 4)');
    expect(write.inputs).toEqual({ id0: 'c', id1: 'b', id2: 'a', id3: 'future' });
    expect(m.commit).toHaveBeenCalled();
  });

  it('409s (as a slot-order conflict) when an id is not in the section on that board', async () => {
    m.locked = [...inView('a', 'b'), { id: 'future', in_view: 0 }];
    const err = await reorderLaneSection(pool, { section: 'OPEN_RENTAL', date: '2026-10-13', orderedIds: ['a', 'future', 'gone'] }).catch((e) => e);
    expect(err).toBeInstanceOf(LaneOrderConflictError);
    expect(err).toBeInstanceOf(SlotOrderConflictError);
    expect(err.unknownIds).toEqual(['future', 'gone']);
    expect(err.message).toMatch(/no longer in this section/);
    expect(writes()).toHaveLength(0);
    expect(m.rollback).toHaveBeenCalled();
  });

  it('chunks very long sections so no statement nears the parameter cap', async () => {
    m.locked = inView(...Array.from({ length: 450 }, (_, i) => `j${i}`));
    await reorderLaneSection(pool, { section: 'WAITLIST', date: '2026-10-13', orderedIds: ['j449'] });
    const chunks = writes();
    expect(chunks).toHaveLength(2);
    expect(Object.keys(chunks[0].inputs)).toHaveLength(400);
    expect(chunks[1].query).toContain('(@id0, 401)');
  });

  it('rolls back when the write fails', async () => {
    m.failWrite = true;
    await expect(reorderLaneSection(pool, { section: 'BREAKDOWN', date: '2026-10-13', orderedIds: ['a'] })).rejects.toThrow('write failed');
    expect(m.rollback).toHaveBeenCalled();
    expect(m.commit).not.toHaveBeenCalled();
  });

  it('refuses before opening a transaction when the column cannot exist', async () => {
    m.ensure.mockResolvedValue(false);
    await expect(reorderLaneSection(pool, { section: 'WAITLIST', date: '2026-10-13', orderedIds: ['a'] })).rejects.toBeInstanceOf(LaneRankUnavailableError);
    expect(m.begin).not.toHaveBeenCalled();
  });
});

describe('section membership', () => {
  it('folds legacy RETURNS rows into Open / Close by their plate, after the lane’s own rows', () => {
    expect(SECTION_SPECS.OPEN_RENTAL.base).toContain("j.time_slot = 'RETURNS' AND LTRIM(RTRIM(ISNULL(j.replacement_vehicle, ''))) = ''");
    expect(SECTION_SPECS.CLOSE_RENTAL.base).toContain("j.time_slot = 'RETURNS' AND NOT (LTRIM(RTRIM(ISNULL(j.replacement_vehicle, ''))) = '')");
    expect(laneOrderBy('OPEN_RENTAL')).toContain("CASE WHEN j.time_slot = 'RETURNS' THEN 1 ELSE 0 END");
  });

  it('keeps each section’s default order for unranked rows', () => {
    expect(laneOrderBy('READY_RETURN')).toMatch(/j\.lane_rank, j\.updated_at DESC, j\.id$/);
    expect(laneOrderBy('WAITLIST')).toMatch(/j\.lane_rank, j\.job_date, j\.slot_order, j\.created_at, j\.id$/);
  });

  it('lists only on-board jobs in the board lanes, and the Wait List’s own rule', () => {
    expect(SECTION_SPECS.BREAKDOWN.base).toContain("NOT IN ('COMPLETED', 'READY_RETURN', 'CANCELLED')");
    expect(SECTION_SPECS.WAITLIST.base).toBe("j.time_slot = 'WAITLIST' AND (j.status IS NULL OR j.status NOT IN ('CANCELLED', 'COMPLETED'))");
    expect(SECTION_SPECS.READY_RETURN.base).toContain("j.status = 'READY_RETURN'");
  });
});

describe('clearing the rank when a job changes section', () => {
  it('compares the section before and after the write', () => {
    const sql = laneRankOnMoveClause('p3', 'p5');
    expect(sql).toMatch(/^lane_rank = CASE WHEN .* THEN fc_detailing_jobs\.lane_rank ELSE NULL END$/);
    expect(sql).toContain("UPPER(ISNULL(fc_detailing_jobs.status, '')) IN ('READY_RETURN', 'COMPLETED') THEN 'RTR'");
    expect(sql).toContain("UPPER(ISNULL(@p5, '')) IN ('READY_RETURN', 'COMPLETED') THEN 'RTR'");
    expect(sql).toContain('ISNULL(@p3, \'\')');
  });

  it('a status-only change keeps the old slot as the new one', () => {
    const sql = laneRankOnMoveClause(undefined, 'p1');
    expect(sql).not.toContain('@p3');
    expect(sql.match(/ISNULL\(fc_detailing_jobs\.time_slot, ''\)/g)).toHaveLength(2);
  });

  it('is skipped (never failing the write) while the column cannot exist', async () => {
    expect(await laneRankMoveSet({ slot: "'WAITLIST'" })).toMatch(/^, lane_rank = CASE WHEN .*ISNULL\('WAITLIST', ''\)/);
    m.ensure.mockResolvedValue(false);
    expect(await laneRankMoveSet({ slot: "'WAITLIST'" })).toBe('');
    m.known.mockReturnValue(false);
    expect(laneRankMoveSetIfKnown({ status: "'COMPLETED'" })).toBe('');
    m.known.mockReturnValue(true);
    expect(laneRankMoveSetIfKnown({ status: "'COMPLETED'" })).toContain("UPPER(ISNULL('COMPLETED', ''))");
  });
});
