import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  getUser: vi.fn(),
  enforceRunnerTier: vi.fn(),
  isFollower: vi.fn(),
  oldFollower: vi.fn(),
  record: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int', Decimal: () => 'Decimal', Bit: 'Bit' },
}));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUser }));
vi.mock('@/server/runnerAttachments', () => ({ verifyRunnerAttachment: vi.fn() }));
vi.mock('@/server/events', () => ({ pushRunnerUpdate: vi.fn() }));
vi.mock('@/server/detailing/laneOrder', () => ({ laneRankMoveSet: vi.fn().mockResolvedValue('') }));
vi.mock('@/server/claims/runnerClaimTier', () => ({ enforceRunnerTier: m.enforceRunnerTier }));
vi.mock('@/server/sameTrip/follower', () => ({
  isReportVisitFollower: m.isFollower, isSameTripFollower: m.oldFollower, recordSameTripZeroPay: m.record,
}));

import { POST } from './route';

interface Sent { q: string; inputs: Record<string, unknown> }
function makePool() {
  const sent: Sent[] = [];
  return {
    sent,
    request: () => {
      const inputs: Record<string, unknown> = {};
      const c = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return c; },
        query: async (q: string) => {
          sent.push({ q, inputs: { ...inputs } });
          if (/FROM fc_runner_tokens/.test(q)) return { recordset: [{ token: 't1', job_id: 'J1', runner_name: 'Ravi', expires_at: null, revoked_at: null }] };
          if (/FROM fc_runner_rates/.test(q)) return { recordset: [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }] };
          if (/OUTPUT INSERTED/.test(q)) return { recordset: [{ id: 9 }] };
          return { recordset: [] };
        },
      };
      return c;
    },
  };
}

const call = () => POST(
  new NextRequest('http://localhost/api/runner/t1/submit-claim', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: 'rt_t1=t1' },
    body: JSON.stringify({ numDetails: 3, majorClaimTier: 'TIER_2', vehExpenseDeclared: false, rplExpenseDeclared: false, photos: [] }),
  }),
  { params: Promise.resolve({ token: 't1' }) },
);
const submission = (p: ReturnType<typeof makePool>) => p.sent.find((s) => /INSERT INTO fc_runner_submissions/.test(s.q))!;

beforeEach(() => {
  vi.clearAllMocks();
  m.getUser.mockResolvedValue({ email: 'ravi@gb.com' });
  m.enforceRunnerTier.mockResolvedValue('TIER_2');
  m.isFollower.mockResolvedValue(false);
});

describe('runner link claim', () => {
  it('a lead keeps its details and tier', async () => {
    const p = makePool();
    m.getPool.mockResolvedValue(p);
    expect((await call()).status).toBe(200);
    expect(submission(p).inputs).toMatchObject({ num_details: 3, major_tier: 'TIER_2', trip_total: 25 });
    expect(m.record).not.toHaveBeenCalled();
  });

  it('a Same Trip follower files 0 details, no tier, $0 — still 200', async () => {
    const p = makePool();
    m.getPool.mockResolvedValue(p);
    m.isFollower.mockResolvedValue(true);
    const res = await call();
    expect(res.status).toBe(200);
    expect(submission(p).inputs).toMatchObject({ num_details: 0, major_tier: null, major_amount: null, trip_total: 0 });
    // Judged like a filed report: the claimant's own pair (day + seq), not "today, seq null" (final review 2).
    expect(m.isFollower).toHaveBeenCalledWith(p, { jobId: 'J1', who: { email: 'ravi@gb.com', name: 'Ravi' }, visitSeq: null });
    expect(m.oldFollower).not.toHaveBeenCalled();
    expect(m.record).toHaveBeenCalledTimes(1);
  });

  it('a failing follower check never blocks the claim', async () => {
    const p = makePool();
    m.getPool.mockResolvedValue(p);
    m.isFollower.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call()).status).toBe(200);
    expect(submission(p).inputs).toMatchObject({ num_details: 3, trip_total: 25 });
  });
});
