import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), hasCol: vi.fn(), offer: vi.fn() }));
const { AuthError } = vi.hoisted(() => ({
  AuthError: class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
}));
vi.mock('@/lib/auth', () => ({ AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({}), sql: {} }));
vi.mock('@/server/sameTrip/schema', () => ({ hasSameTripColumn: m.hasCol }));
vi.mock('@/server/sameTrip/store', () => ({
  SameTripError: class SameTripError extends Error {
    constructor(public code: string) { super(code); }
  },
}));
vi.mock('@/server/sameTrip/office', () => ({ offerableCandidates: m.offer }));

import { GET } from './route';
import { SameTripError } from '@/server/sameTrip/store';

const params = Promise.resolve({ id: 'J1' });

describe('same-trip candidates route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.hasCol.mockResolvedValue(true);
    m.requireModuleAction.mockResolvedValue({ userId: 1, email: 'a@b.c' });
    m.offer.mockResolvedValue([{ id: 'J2' }]);
  });

  it('passes the trimmed q and returns the rows', async () => {
    const res = await GET(new NextRequest('http://localhost/x?q=%20SAA%20'), { params });
    expect(res.status).toBe(200);
    expect(m.offer).toHaveBeenCalledWith(expect.anything(), 'J1', 'SAA');
    expect((await res.json()).data).toEqual([{ id: 'J2' }]);
  });

  it('403 without ccr-amend; 409 when the column is absent', async () => {
    m.requireModuleAction.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await GET(new NextRequest('http://localhost/x'), { params })).status).toBe(403);
    m.hasCol.mockResolvedValue(false);
    const res = await GET(new NextRequest('http://localhost/x'), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SAME_TRIP_UNAVAILABLE');
  });

  it('404 for an unknown job', async () => {
    m.offer.mockRejectedValue(new SameTripError('NOT_FOUND' as never));
    expect((await GET(new NextRequest('http://localhost/x'), { params })).status).toBe(404);
  });
});
