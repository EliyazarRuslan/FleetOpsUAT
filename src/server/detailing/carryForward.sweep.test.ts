import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  sent: [] as { q: string; inputs: Record<string, unknown> }[],
  candidates: [] as { id: string; time_slot: string; workshop_scopes: string | null }[],
  ensure: vi.fn(async () => true),
}));

vi.mock('@/lib/db', () => {
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.input = (k: string, _t: unknown, v: unknown) => { inputs[k] = v; return c; };
      c.query = async (q: string) => {
        m.sent.push({ q, inputs });
        if (q.includes('FROM fc_detailing_jobs j')) return { recordset: m.candidates };
        return { recordset: [] };
      };
      return c;
    },
  };
  const type = () => 'type';
  return { getPool: async () => pool, sql: { NVarChar: type, Date: type, VarChar: type } };
});
vi.mock('./laneRankColumn', () => ({ ensureLaneRankColumn: m.ensure, laneRankColumnKnown: () => true }));

import { runCarryForwardSweep } from './carryForward';

const CCR = JSON.stringify([{ workshop: 'Vicom', scope: 'x', ccr: 'Ken Ng' }]);
const updates = () => m.sent.filter((c) => c.q.includes('UPDATE fc_detailing_jobs'));

beforeEach(() => {
  m.sent.length = 0;
  m.candidates = [];
  m.ensure.mockResolvedValue(true);
});

describe('runCarryForwardSweep — section run order', () => {
  it('a job parked on the Wait List lands at the bottom of its unranked block', async () => {
    m.candidates = [{ id: 'w1', time_slot: '0930', workshop_scopes: null }];
    const result = await runCarryForwardSweep(new Date('2026-10-13T12:00:00Z'));
    expect(result.waitlisted).toBe(1);
    const [update] = updates();
    expect(update.q).toContain("SET time_slot = 'WAITLIST'");
    expect(update.q).toMatch(/, lane_rank = CASE WHEN [\s\S]*ISNULL\('WAITLIST', ''\)[\s\S]* ELSE NULL END, updated_at/);
  });

  it('a job rolled to the next day keeps its slot and never touches lane_rank', async () => {
    m.candidates = [{ id: 'c1', time_slot: '1130', workshop_scopes: CCR }];
    await runCarryForwardSweep(new Date('2026-10-13T12:00:00Z'));
    const [update] = updates();
    expect(update.q).toContain('SET job_date = @to');
    expect(update.q).not.toContain('lane_rank');
  });

  it('still parks the job when the column cannot exist', async () => {
    m.ensure.mockResolvedValue(false);
    m.candidates = [{ id: 'w1', time_slot: '0930', workshop_scopes: null }];
    const result = await runCarryForwardSweep(new Date('2026-10-13T12:00:00Z'));
    expect(result).toMatchObject({ waitlisted: 1, errors: [] });
    expect(updates()[0].q).not.toContain('lane_rank');
  });
});
