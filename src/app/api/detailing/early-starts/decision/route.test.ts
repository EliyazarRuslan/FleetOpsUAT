import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  class EarlyStartError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  return {
    AuthError,
    EarlyStartError,
    requireModuleAction: vi.fn(),
    decideEarlyStart: vi.fn(),
    pushJobUpdated: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('@/server/detailing/amendReport', () => ({ AmendError: class extends Error { status = 409; } }));
vi.mock('@/server/claims/earlyStartDecide', () => ({
  decideEarlyStart: m.decideEarlyStart,
  EarlyStartError: m.EarlyStartError,
}));

import { POST } from './route';

const TRAFFIC = { userId: 7, email: 'traffic@x.com', role: 'traffic_controller', fullName: 'Lee K' };
const BODY = { jobId: 'job-1', visitSeq: 1, mobileUserId: 'mu-1', decision: 'AUTHORIZED' };

const post = (body: unknown) =>
  new NextRequest('http://localhost/api/detailing/early-starts/decision', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(TRAFFIC);
  m.decideEarlyStart.mockResolvedValue({ item: { state: 'AUTHORIZED' }, changed: true });
});

describe('POST /api/detailing/early-starts/decision', () => {
  it('gates on detailing::authorize-early-start with Traffic in the legacy roles', async () => {
    await POST(post(BODY));
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'authorize-early-start', {
      legacyRoles: expect.arrayContaining(['traffic_controller']),
    });
  });

  it('403s without the grant', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    expect((await POST(post(BODY))).status).toBe(403);
    expect(m.decideEarlyStart).not.toHaveBeenCalled();
  });

  it('authorizes as the signed-in user and pushes a live refresh', async () => {
    const res = await POST(post(BODY));
    expect(res.status).toBe(200);
    expect(m.decideEarlyStart).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1', visitSeq: 1, decision: 'AUTHORIZED', note: null,
      actor: { userId: 7, email: 'traffic@x.com', fullName: 'Lee K' },
    }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('requires a reason to decline', async () => {
    const res = await POST(post({ ...BODY, decision: 'DECLINED', note: ' ' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/reason/i);
  });

  it('accepts a legacy visit without a seq', async () => {
    expect((await POST(post({ ...BODY, visitSeq: null }))).status).toBe(200);
  });

  it('maps rule refusals (cap, own visit) to their status', async () => {
    m.decideEarlyStart.mockRejectedValue(new m.EarlyStartError('already has the early-start $25', 409));
    const res = await POST(post(BODY));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('already has');
  });

  it('does not push a refresh for a no-op repeat', async () => {
    m.decideEarlyStart.mockResolvedValue({ item: {}, changed: false });
    await POST(post(BODY));
    expect(m.pushJobUpdated).not.toHaveBeenCalled();
  });
});
