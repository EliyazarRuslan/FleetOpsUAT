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

describe('GET /api/sla/breaches — cancelled jobs never breach', () => {
  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 'u1', email: 'cce@x' });
  });

  it('both breakdown-case rules skip cases whose planner job was cancelled', async () => {
    const calls: string[] = [];
    m.getReadPool.mockResolvedValue(capturingPool(calls));
    const res = await GET(new NextRequest('http://localhost/api/sla/breaches'));
    expect(res.status).toBe(200);
    const caseRules = calls.filter((q) => q.includes('FROM breakdown_cases bc'));
    expect(caseRules).toHaveLength(2);
    for (const q of caseRules) {
      expect(q).toContain('LEFT JOIN fc_detailing_jobs dj ON dj.id = bc.source_detailing_job_id');
      expect(q).toContain("dj.status <> 'CANCELLED'");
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
