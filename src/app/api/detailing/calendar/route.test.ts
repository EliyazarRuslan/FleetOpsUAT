import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    requireModuleView: vi.fn(),
    getEffectiveSlotLimits: vi.fn(async () => ({ '0930': 9, '1130': 9, '1330': 7 })),
    query: vi.fn(async () => ({ recordset: [] as Record<string, unknown>[] })),
    inputs: [] as [string, unknown][],
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError, getUserFromRequest: vi.fn() }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));
vi.mock('@/server/detailing/slotCapacity', () => ({
  getEffectiveSlotLimits: m.getEffectiveSlotLimits,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({
    request: () => {
      const ctx = {
        input: (name: string, _type: unknown, value: unknown) => {
          m.inputs.push([name, value]);
          return ctx;
        },
        query: m.query,
      };
      return ctx;
    },
  })),
  sql: { VarChar: (n: number) => `VarChar(${n})` },
}));

import { GET } from './route';

const CCE = { userId: 1, email: 'cce@x.com', role: 'cce' };

const req = (qs = '') => new NextRequest(`http://localhost/api/detailing/calendar${qs}`);

const row = (job_date: string, time_slot: string, status: string | null, cnt: number) => ({
  job_date, time_slot, status, cnt,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.inputs.length = 0;
  m.requireModuleView.mockResolvedValue(CCE);
  m.getEffectiveSlotLimits.mockResolvedValue({ '0930': 9, '1130': 9, '1330': 7 });
  m.query.mockResolvedValue({ recordset: [] });
});

describe('GET /api/detailing/calendar — authorization', () => {
  it('gates on detailing module view', async () => {
    await GET(req('?month=2026-07'));
    expect(m.requireModuleView).toHaveBeenCalledWith(expect.anything(), 'detailing');
  });

  it('propagates 401 from the gate', async () => {
    m.requireModuleView.mockRejectedValue(new m.AuthError('Not authenticated', 401));
    expect((await GET(req('?month=2026-07'))).status).toBe(401);
  });

  it('propagates 403 from the gate and never queries', async () => {
    m.requireModuleView.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    expect((await GET(req('?month=2026-07'))).status).toBe(403);
    expect(m.query).not.toHaveBeenCalled();
  });
});

describe('GET /api/detailing/calendar — month validation', () => {
  it.each(['?month=2026-13', '?month=2026-00', '?month=2026-7', '?month=2026-07-01', '?month=july'])(
    'rejects %s',
    async (qs) => {
      const res = await GET(req(qs));
      expect(res.status).toBe(400);
      expect(m.query).not.toHaveBeenCalled();
    },
  );

  it('defaults to the current Singapore month when absent', async () => {
    const res = await GET(req());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.month).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
  });

  it('windows the query on the month, inclusive of both ends', async () => {
    await GET(req('?month=2026-02'));
    expect(m.inputs).toEqual([['from', '2026-02-01'], ['to', '2026-02-28']]);
  });

  it('handles a leap February', async () => {
    await GET(req('?month=2028-02'));
    expect(m.inputs).toEqual([['from', '2028-02-01'], ['to', '2028-02-29']]);
  });
});

describe('GET /api/detailing/calendar — aggregation', () => {
  it('groups a day into lane and status counts', async () => {
    m.query.mockResolvedValue({
      recordset: [
        row('2026-07-02', '0930', 'COMPLETED', 3),
        row('2026-07-02', '0930', 'PENDING', 2),
        row('2026-07-02', '1330', 'IN_PROGRESS', 1),
        row('2026-07-05', 'RETURNS', null, 4),
      ],
    });

    const { data } = await (await GET(req('?month=2026-07'))).json();
    expect(data.days).toEqual([
      {
        date: '2026-07-02',
        total: 6,
        bySlot: { '0930': 5, '1330': 1 },
        statuses: { completed: 3, outstanding: 3, cancelled: 0, open: 3 },
      },
      {
        date: '2026-07-05',
        total: 4,
        bySlot: { RETURNS: 4 },
        statuses: { completed: 0, outstanding: 4, cancelled: 0, open: 4 },
      },
    ]);
  });

  it('keeps cancelled jobs out of the total and the lane fill', async () => {
    m.query.mockResolvedValue({
      recordset: [
        row('2026-07-02', '0930', 'CANCELLED', 5),
        row('2026-07-02', '0930', 'PENDING', 1),
      ],
    });

    const { data } = await (await GET(req('?month=2026-07'))).json();
    expect(data.days[0]).toEqual({
      date: '2026-07-02',
      total: 1,
      bySlot: { '0930': 1 },
      statuses: { completed: 0, outstanding: 1, cancelled: 5, open: 1 },
    });
  });

  it('counts only jobs still to do as open', async () => {
    m.query.mockResolvedValue({
      recordset: [
        row('2026-07-02', '0930', 'PENDING', 2),
        row('2026-07-02', '0930', 'FAILED', 1),
        row('2026-07-02', '1130', 'READY_RETURN', 1),
        row('2026-07-02', 'WAITLIST', 'PENDING', 3),
        row('2026-07-02', 'BREAKDOWN', 'IN_PROGRESS', 1),
      ],
    });
    const { data } = await (await GET(req('?month=2026-07'))).json();
    expect(data.days[0].statuses.open).toBe(3);
    expect(data.days[0].statuses.outstanding).toBe(8);
  });

  it('files a blank lane under 0930, the planner default', async () => {
    m.query.mockResolvedValue({ recordset: [row('2026-07-02', '', 'PENDING', 2)] });
    const { data } = await (await GET(req('?month=2026-07'))).json();
    expect(data.days[0].bySlot).toEqual({ '0930': 2 });
  });

  it('sorts days ascending regardless of row order', async () => {
    m.query.mockResolvedValue({
      recordset: [
        row('2026-07-20', '0930', 'PENDING', 1),
        row('2026-07-03', '0930', 'PENDING', 1),
        row('2026-07-11', '0930', 'PENDING', 1),
      ],
    });
    const { data } = await (await GET(req('?month=2026-07'))).json();
    expect(data.days.map((d: { date: string }) => d.date)).toEqual([
      '2026-07-03', '2026-07-11', '2026-07-20',
    ]);
  });

  it('serves the effective capacities alongside the days', async () => {
    m.getEffectiveSlotLimits.mockResolvedValue({ '0930': 12, '1130': 9, '1330': 7 });
    const { data } = await (await GET(req('?month=2026-07'))).json();
    expect(data.capacities).toEqual({ '0930': 12, '1130': 9, '1330': 7 });
  });

  it('returns an empty day list for a month with no jobs', async () => {
    const res = await GET(req('?month=2026-09'));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ success: true, data: { month: '2026-09', days: [] } });
  });

  it('500s when the query fails', async () => {
    m.query.mockRejectedValue(new Error('boom'));
    const res = await GET(req('?month=2026-07'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('boom');
  });
});
