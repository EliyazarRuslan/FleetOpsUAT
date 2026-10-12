import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), getReadPool: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));

import { GET } from './route';

function capturingPool(calls: string[]) {
  return {
    request: vi.fn(() => ({
      query: vi.fn(async (text: string) => {
        calls.push(text);
        return { recordset: [] };
      }),
    })),
  };
}

describe('GET /api/sla/breaches — counting rules', () => {
  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 'u1', email: 'cce@x' });
  });

  it('both breakdown-case rules count every OPEN case, whatever its planner job status', async () => {
    // A case and its planner job are independent: a cancelled planner job
    // does not stop the CCR's recovery, so the case can still breach.
    const calls: string[] = [];
    m.getReadPool.mockResolvedValue(capturingPool(calls));
    const res = await GET(new NextRequest('http://localhost/api/sla/breaches'));
    expect(res.status).toBe(200);
    const caseRules = calls.filter((q) => q.includes('FROM breakdown_cases bc'));
    expect(caseRules).toHaveLength(2);
    for (const q of caseRules) {
      expect(q).toContain("bc.status = 'OPEN'");
      expect(q).not.toContain("dj.status <> 'CANCELLED'");
      expect(q).not.toContain('dj.status IS NULL');
    }
  });

  it('the detailing-job rules already exclude cancelled jobs', async () => {
    const calls: string[] = [];
    m.getReadPool.mockResolvedValue(capturingPool(calls));
    await GET(new NextRequest('http://localhost/api/sla/breaches'));
    const waitlist = calls.find((q) => q.includes("dj.time_slot = 'WAITLIST'"))!;
    expect(waitlist).toContain("'CANCELLED'");
    const rtr = calls.find((q) => q.includes("dj.status = 'READY_RETURN'"))!;
    expect(rtr).toBeDefined();
  });
});

describe('GET /api/sla/breaches — case links', () => {
  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 'u1', email: 'cce@x' });
  });

  it('returns the planner job id and date so the banner can open the job', async () => {
    let n = 0;
    const sets = [
      [],
      [{ id: 'W1', vehicle_no: 'SAB1A', customer: null, job_date: '2026-09-20', actual_days: 9 }],
      [],
      [{ id: 'R1', vehicle_no: 'SCD2B', customer: null, job_date: '2026-10-01', actual_days: 4 }],
    ];
    m.getReadPool.mockResolvedValue({
      request: vi.fn(() => ({ query: vi.fn(async () => ({ recordset: sets[n++] })) })),
    });
    const json = await (await GET(new NextRequest('http://localhost/api/sla/breaches'))).json();
    const byType = Object.fromEntries(json.data.map((b: { type: string }) => [b.type, b]));
    expect(byType.WAITLIST_AGED).toMatchObject({ caseId: 'W1', jobDate: '2026-09-20' });
    expect(byType.RTR_AGED).toMatchObject({ caseId: 'R1', jobDate: '2026-10-01' });
  });
});
