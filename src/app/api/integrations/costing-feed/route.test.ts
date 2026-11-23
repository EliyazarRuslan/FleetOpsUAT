import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getReadPool: vi.fn(),
  loadCostingFeed: vi.fn(),
  checkRateLimit: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/server/integrations/costing/feed', () => ({ loadCostingFeed: m.loadCostingFeed }));

import { GET } from './route';

const SECRET = 'k'.repeat(40);
const FEED = { generatedAt: '2026-11-23T06:00:00.000Z', vehicles: [], customers: [] };

function req(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/integrations/costing-feed', { headers });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.COSTING_FEED_SECRET = SECRET;
  m.getReadPool.mockResolvedValue({});
  m.loadCostingFeed.mockResolvedValue(FEED);
  m.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 29, resetIn: 60000, justTripped: false });
});

afterEach(() => {
  delete process.env.COSTING_FEED_SECRET;
  vi.restoreAllMocks();
});

describe('GET /api/integrations/costing-feed', () => {
  it('503 when COSTING_FEED_SECRET is unset', async () => {
    delete process.env.COSTING_FEED_SECRET;
    const res = await GET(req({ 'x-integration-key': SECRET }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ success: false, error: 'Costing feed is not enabled' });
    expect(m.loadCostingFeed).not.toHaveBeenCalled();
    expect(m.checkRateLimit).not.toHaveBeenCalled();
  });

  it('503 when the secret is shorter than 32 characters, even if presented', async () => {
    process.env.COSTING_FEED_SECRET = 'short-secret';
    const res = await GET(req({ 'x-integration-key': 'short-secret' }));
    expect(res.status).toBe(503);
    expect(m.loadCostingFeed).not.toHaveBeenCalled();
    expect(m.checkRateLimit).not.toHaveBeenCalled();
  });

  it('401 when the key header is missing or wrong', async () => {
    const attempts: Record<string, string>[] = [{}, { 'x-integration-key': 'wrong' }, { 'x-integration-key': 'k'.repeat(41) }];
    for (const headers of attempts) {
      const res = await GET(req(headers));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ success: false, error: 'Invalid integration key' });
    }
    expect(m.loadCostingFeed).not.toHaveBeenCalled();
    expect(m.checkRateLimit).not.toHaveBeenCalled();
  });

  it('401 for a staff session cookie with no key', async () => {
    const res = await GET(req({ cookie: 'fleetops_token=valid-staff-session' }));
    expect(res.status).toBe(401);
    expect(m.loadCostingFeed).not.toHaveBeenCalled();
    expect(m.checkRateLimit).not.toHaveBeenCalled();
  });

  it('200 with the feed and no-store when the key matches', async () => {
    const res = await GET(req({ 'x-integration-key': SECRET }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: FEED });
    expect(m.loadCostingFeed).toHaveBeenCalledWith({}, expect.any(Date));
    expect(m.checkRateLimit).toHaveBeenCalledWith('costing-feed', { max: 30, windowMs: 60_000 });
  });

  it('500 with a generic error and no payload leak when the query throws', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.loadCostingFeed.mockRejectedValue(new Error('connection reset'));
    const res = await GET(req({ 'x-integration-key': SECRET }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Feed unavailable' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('[costing-feed] connection reset');
  });

  it('429 after the per-minute limit', async () => {
    m.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetIn: 1000, justTripped: true });
    const res = await GET(req({ 'x-integration-key': SECRET }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ success: false, error: 'Too many requests' });
    expect(m.loadCostingFeed).not.toHaveBeenCalled();
  });
});
