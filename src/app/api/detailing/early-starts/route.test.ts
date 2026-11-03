import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleView: vi.fn(),
  loadEarlyJobs: vi.fn(),
  hasEarlyJobSchema: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 401; } }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({ request: () => ({}) }) }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));
vi.mock('@/server/claims/earlyJobList', () => ({ loadEarlyJobs: m.loadEarlyJobs }));
vi.mock('@/server/claims/earlyJobStore', () => ({ hasEarlyJobSchema: m.hasEarlyJobSchema }));

import { GET } from './route';

const get = (qs: string) => new NextRequest(`http://localhost/api/detailing/early-starts?${qs}`);

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleView.mockResolvedValue({ userId: 1 });
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.loadEarlyJobs.mockResolvedValue([{ jobId: 'job-1' }]);
});

describe('GET /api/detailing/early-starts', () => {
  it('returns the tagged jobs with the rule constants', async () => {
    const res = await GET(get('date=2026-10-14'));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ cutoff: '08:30', tagLimit: '09:15', amount: 25, items: [{ jobId: 'job-1' }] });
    expect(m.loadEarlyJobs).toHaveBeenCalledWith(expect.anything(), { date: '2026-10-14' });
  });

  it('400 without a date or job', async () => {
    expect((await GET(get('date=nope'))).status).toBe(400);
  });

  it('returns an empty list before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect((await (await GET(get('jobId=job-1'))).json()).data.items).toEqual([]);
    expect(m.loadEarlyJobs).not.toHaveBeenCalled();
  });
});
