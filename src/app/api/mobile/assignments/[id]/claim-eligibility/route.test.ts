import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  resolveVisitEligibility: vi.fn(),
  loadEarlyJobView: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/claims/visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));
vi.mock('@/server/claims/earlyJobView', () => ({ loadEarlyJobView: m.loadEarlyJobView }));

import { GET } from './route';

const req = () => new NextRequest('http://localhost/api/mobile/assignments/job-1/claim-eligibility');
const params = Promise.resolve({ id: 'job-1' });

beforeEach(() => {
  vi.clearAllMocks();
  m.getReadPool.mockResolvedValue({});
  m.loadEarlyJobView.mockResolvedValue(null);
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
    expect((await res.json()).data).toEqual({ allowedTier: 'claim40', ordinal: 6, startedAt: '2026-09-29T00:10:00Z', reason: null, earlyJob: null });
    expect(m.resolveVisitEligibility).toHaveBeenCalledWith({}, 'job-1', { email: 'ravi@x.com', name: 'Ravi' });
  });

  it('allows the locked $25 while the Early Job pays and returns its view', async () => {
    m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu', email: 'ravi@x.com', fullName: 'Ravi' });
    m.resolveVisitEligibility.mockResolvedValue({
      facts: { ordinal: 1, startedAt: null, outcome: 'COMPLETED' }, allowed: null, reason: 'Unlocks from your 5th visit of the day — this is visit 1.',
    });
    const view = { state: 'ON_TIME', departedAt: '2026-10-14T00:12:00.000Z', cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false };
    m.loadEarlyJobView.mockResolvedValue(view);
    const { data } = await (await GET(req(), { params })).json();
    expect(data).toMatchObject({ allowedTier: 'claim25', reason: null, earlyJob: view });
  });

  it('keeps a higher rule tier ($40) while the Early Job pays', async () => {
    m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu', email: 'ravi@x.com', fullName: 'Ravi' });
    m.resolveVisitEligibility.mockResolvedValue({
      facts: { ordinal: 6, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim40', reason: null,
    });
    const view = { state: 'ON_TIME', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false };
    m.loadEarlyJobView.mockResolvedValue(view);
    const { data } = await (await GET(req(), { params })).json();
    expect(data).toMatchObject({ allowedTier: 'claim40', earlyJob: view });
  });

  it('still answers when the Early Job view fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu', email: 'ravi@x.com', fullName: 'Ravi' });
    m.resolveVisitEligibility.mockResolvedValue({ facts: { ordinal: 6, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim40', reason: null });
    m.loadEarlyJobView.mockRejectedValue(new Error('boom'));
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ allowedTier: 'claim40', earlyJob: null });
    vi.mocked(console.error).mockRestore();
  });
});
