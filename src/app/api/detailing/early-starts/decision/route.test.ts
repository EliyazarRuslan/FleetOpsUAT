import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  class EarlyJobError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  return { AuthError, EarlyJobError, requireModuleAction: vi.fn(), decideEarlyJob: vi.fn(), pushJobUpdated: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('@/server/detailing/amendReport', () => ({ AmendError: class extends Error { status = 409; } }));
vi.mock('@/server/claims/earlyJobDecide', () => ({ decideEarlyJob: m.decideEarlyJob }));
vi.mock('@/server/claims/earlyJobCap', () => ({ EarlyJobError: m.EarlyJobError }));

import { POST } from './route';

const TRAFFIC = { userId: 7, email: 'traffic@x.com', role: 'traffic_controller', fullName: 'Lee K' };
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/detailing/early-starts/decision', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(TRAFFIC);
  m.decideEarlyJob.mockResolvedValue({ item: { state: 'UNTAGGED' }, changed: true });
});

describe('POST /api/detailing/early-starts/decision', () => {
  it('is Traffic-only (detailing::authorize-early-start)', async () => {
    await POST(post({ jobId: 'job-1', decision: 'UNTAG' }));
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'authorize-early-start', {
      legacyRoles: ['traffic_controller'],
    });
  });

  it('passes the action, note and actor and pushes a live refresh', async () => {
    const res = await POST(post({ jobId: 'job-1', decision: 'RESTORE', note: '  Jam on PIE ' }));
    expect(res.status).toBe(200);
    expect(m.decideEarlyJob).toHaveBeenCalledWith({
      jobId: 'job-1', action: 'RESTORE', note: 'Jam on PIE',
      actor: { userId: 7, email: 'traffic@x.com', fullName: 'Lee K' },
    });
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('400 on an unknown decision (v1 AUTHORIZED is gone)', async () => {
    expect((await POST(post({ jobId: 'job-1', decision: 'AUTHORIZED' }))).status).toBe(400);
    expect(m.decideEarlyJob).not.toHaveBeenCalled();
  });

  it('maps EarlyJobError statuses', async () => {
    m.decideEarlyJob.mockRejectedValue(new m.EarlyJobError('A reason is required', 400));
    const res = await POST(post({ jobId: 'job-1', decision: 'RESTORE' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('A reason is required');
  });

  it('403 without the grant', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Forbidden', 403));
    expect((await POST(post({ jobId: 'job-1', decision: 'UNTAG' }))).status).toBe(403);
  });
});
