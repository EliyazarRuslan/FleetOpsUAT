import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  resolveVisitEligibility: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/claims/visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));

import { GET } from './route';

const req = () => new NextRequest('http://localhost/api/mobile/assignments/job-1/claim-eligibility');
const params = Promise.resolve({ id: 'job-1' });

beforeEach(() => {
  vi.clearAllMocks();
  m.getReadPool.mockResolvedValue({});
});

describe('GET claim-eligibility', () => {
  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await GET(req(), { params })).status).toBe(401);
  });

  it('returns the allowed tier for the caller\'s current visit', async () => {
    m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu', email: 'ravi@x.com', fullName: 'Ravi' });
    m.resolveVisitEligibility.mockResolvedValue({
      facts: { ordinal: 6, startedAt: '2026-09-29T00:10:00Z', outcome: 'COMPLETED' },
      allowed: 'claim40',
      reason: null,
    });
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ allowedTier: 'claim40', ordinal: 6, startedAt: '2026-09-29T00:10:00Z', reason: null });
    expect(m.resolveVisitEligibility).toHaveBeenCalledWith({}, 'job-1', { email: 'ravi@x.com', name: 'Ravi' });
  });
});
