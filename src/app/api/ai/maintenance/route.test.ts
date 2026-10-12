import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { AuthError, requireModuleView: vi.fn(), getMaxPool: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/lib/maxdb', () => ({ getMaxPool: m.getMaxPool }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));

import { GET } from './route';

const request = () => new NextRequest('http://localhost/api/ai/maintenance');

describe('GET /api/ai/maintenance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireModuleView.mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('reports an unreachable Maximo mirror as an error, not as "no vehicles"', async () => {
    m.getMaxPool.mockRejectedValue(new Error('Could not login because the authentication failed.'));
    const res = await GET(request());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/maximo/i);
  });

  it('returns the scored list when the query succeeds', async () => {
    const query = vi.fn().mockResolvedValue({
      recordset: [{ assetnum: 'A1', gb_regno: 'SX1A', description: 'Van', status: 'OPERATING', lastService: null, repairCount12mo: 0, costLast12mo: 0, openWOs: 0, installdate: null, purchaseprice: 50000 }],
    });
    m.getMaxPool.mockResolvedValue({ request: () => ({ query }) });
    const res = await GET(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0].assetnum).toBe('A1');
  });

  it('keeps auth failures as 401/403', async () => {
    m.requireModuleView.mockRejectedValue(new m.AuthError('Forbidden', 403));
    expect((await GET(request())).status).toBe(403);
  });
});
