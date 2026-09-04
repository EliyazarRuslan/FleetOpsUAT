import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * buildPayout wiring test — the engine (computePayout) is tested in
 * src/lib/breakdownRoster/payout.test.ts; here we only check the server layer
 * hands it the calendar-month window, the holiday set and the joined data.
 */
const m = vi.hoisted(() => ({ getReadPool: vi.fn(), getPool: vi.fn() }));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: {
    Date: 'Date',
    Int: 'Int',
    TinyInt: 'TinyInt',
    Char: () => 'Char',
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    Decimal: () => 'Decimal',
  },
}));

import { buildPayout } from './payout';

/** Pool whose query result is chosen by the table named in the SQL text. */
function poolByTable(rows: Record<string, unknown[]>, seen: string[]) {
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async (text: string) => {
          seen.push(text);
          const table = Object.keys(rows).find((t) => text.includes(t));
          return { recordset: table ? rows[table] : [], rowsAffected: [0] };
        }),
      };
      return c;
    }),
  };
}

const YONG = { userId: 'mu-yong', name: 'Yong', email: 'yong@x.com', active: true };

beforeEach(() => vi.clearAllMocks());

describe('buildPayout', () => {
  it('uses the calendar month window and prices a weekday holiday as SUNPH', async () => {
    const seen: string[] = [];
    m.getReadPool.mockResolvedValue(
      poolByTable(
        {
          // Thu 1 Jan 2026 (public holiday) + Fri 2 Jan 2026 (plain weekday).
          fc_breakdown_roster_days: [
            { date: '2026-01-01', main: 'mu-yong', standby2: null, standby3: null, remarks: null, source: 'PLAN' },
            { date: '2026-01-02', main: 'mu-yong', standby2: null, standby3: null, remarks: null, source: 'PLAN' },
          ],
          fc_breakdown_roster_rates: [
            { id: 1, slot: 1, dayType: 'WEEKDAY', amount: '30.00', effectiveFrom: '2025-03-01', effectiveTo: null, userId: null, note: null },
            { id: 2, slot: 1, dayType: 'SUNPH', amount: '100.00', effectiveFrom: '2025-03-01', effectiveTo: null, userId: null, note: null },
          ],
          fc_public_holidays: [{ d: '2026-01-01' }],
          fc_breakdown_roster_adjustments: [],
          mobile_users: [YONG],
        },
        seen,
      ),
    );

    const report = await buildPayout('2026-01');

    expect(report.month).toBe('2026-01');
    expect(report.from).toBe('2026-01-01');
    expect(report.to).toBe('2026-01-31');
    expect(report.rows).toHaveLength(1);
    const yong = report.rows[0];
    expect(yong.name).toBe('Yong');
    expect(yong.cells[1].SUNPH).toEqual({ days: 1, amount: 100 });
    expect(yong.cells[1].WEEKDAY).toEqual({ days: 1, amount: 30 });
    expect(yong.dutyAmount).toBe(130);
    expect(yong.total).toBe(130);
    // 31 dates in the window, 2 rostered → 29 flagged, not paid.
    expect(report.missingDates).toHaveLength(29);
    // Every read goes through the read pool; nothing touches the write pool.
    expect(m.getPool).not.toHaveBeenCalled();
    expect(seen.some((q) => q.includes('fc_public_holidays'))).toBe(true);
  });

  it('adds the month adjustments on top of duty pay', async () => {
    m.getReadPool.mockResolvedValue(
      poolByTable(
        {
          fc_breakdown_roster_days: [
            { date: '2026-01-02', main: 'mu-yong', standby2: null, standby3: null, remarks: null, source: 'PLAN' },
          ],
          fc_breakdown_roster_rates: [
            { id: 1, slot: 1, dayType: 'WEEKDAY', amount: 30, effectiveFrom: '2025-03-01', effectiveTo: null, userId: null, note: null },
          ],
          fc_public_holidays: [],
          fc_breakdown_roster_adjustments: [
            { id: 9, periodMonth: '2026-01', userId: 'mu-yong', amount: '-12.50', reason: 'Dec overpaid', createdBy: 'Admin', createdAt: new Date('2026-01-05T02:00:00Z') },
          ],
          mobile_users: [YONG],
        },
        [],
      ),
    );

    const report = await buildPayout('2026-01');
    expect(report.rows[0].adjustments).toBe(-12.5);
    expect(report.rows[0].total).toBe(17.5);
  });
});
