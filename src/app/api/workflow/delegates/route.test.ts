import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Delegation is self-service: the endpoint takes no owner id, so a caller can
 * only ever set or clear their OWN delegate. These tests pin that — the userId
 * handed to the engine always comes from the session, never from the body — plus
 * the check that the delegate is a real active user, since delegating hands over
 * this user's approval authority.
 */

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  findUnique: vi.fn(),
  setDelegate: vi.fn(),
  clearDelegate: vi.fn(),
  getActiveDelegateUserId: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/server/db', () => ({ db: { user: { findUnique: m.findUnique } } }));
vi.mock('@/server/workflow', () => ({
  setDelegate: m.setDelegate,
  clearDelegate: m.clearDelegate,
}));
vi.mock('@/server/workflow/repository', () => ({
  getActiveDelegateUserId: m.getActiveDelegateUserId,
}));

import { GET, POST, DELETE } from './route';

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/workflow/delegates', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 7, email: 'u@x.com', role: 'cce', roles: ['cce'] });
  m.findUnique.mockResolvedValue({ status: 'active' });
  m.setDelegate.mockResolvedValue({ success: true, data: { delegateUserId: 9 } });
  m.clearDelegate.mockResolvedValue({ success: true, data: { cleared: true } });
  m.getActiveDelegateUserId.mockResolvedValue(null);
});

describe('/api/workflow/delegates', () => {
  it('401s the anonymous caller on every method', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const req = new NextRequest('http://localhost/api/workflow/delegates');
    expect((await GET(req)).status).toBe(401);
    expect((await POST(post({ delegateUserId: 9 }))).status).toBe(401);
    expect((await DELETE(req)).status).toBe(401);
  });

  it('sets the delegate for the session user, ignoring any userId in the body', async () => {
    const res = await POST(post({ delegateUserId: 9, userId: 1234 }));

    expect(res.status).toBe(200);
    expect(m.setDelegate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, delegateUserId: 9 }),
    );
  });

  it('clears only the session user’s delegate', async () => {
    const res = await DELETE(new NextRequest('http://localhost/api/workflow/delegates'));

    expect(res.status).toBe(200);
    expect(m.clearDelegate).toHaveBeenCalledWith(7);
  });

  it('rejects a delegate that is not an active user', async () => {
    m.findUnique.mockResolvedValue({ status: 'inactive' });
    const res = await POST(post({ delegateUserId: 9 }));

    expect(res.status).toBe(400);
    expect(m.setDelegate).not.toHaveBeenCalled();
  });

  it('rejects an unknown delegate user', async () => {
    m.findUnique.mockResolvedValue(null);
    const res = await POST(post({ delegateUserId: 4242 }));

    expect(res.status).toBe(400);
    expect(m.setDelegate).not.toHaveBeenCalled();
  });
});
