import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), getReadPool: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/replacements/chain', () => ({
  getChainSummaries: vi.fn(async () => new Map([['SGA1A', { rootVehicle: 'SGA1A', hopCount: 1, hops: [], totalDaysCovered: 0, currentCover: null }]])),
  getCoverLoads: vi.fn(async () => new Map([['SGZ9Z', { coveringVehicle: 'SGZ9Z', roots: [] }]])),
  MAX_CHAIN_SUMMARY_ROOTS: 200,
}));
import * as chain from '@/server/replacements/chain';
import { GET } from './route';

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ email: 'u' });
  m.getReadPool.mockResolvedValue({});
});

describe('GET /chains', () => {
  it('returns loads for covers= without requiring roots', async () => {
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/chains?covers=sgz9z'));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.chains).toEqual({});
    expect(json.data.loads).toHaveProperty('SGZ9Z');
    expect(chain.getCoverLoads).toHaveBeenCalledWith(expect.anything(), ['SGZ9Z']);
    expect(chain.getChainSummaries).not.toHaveBeenCalled();
  });

  it('still serves roots= and returns both maps together', async () => {
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/chains?roots=SGA1A&covers=SGZ9Z'));
    const json = await res.json();
    expect(json.data.chains).toHaveProperty('SGA1A');
    expect(json.data.loads).toHaveProperty('SGZ9Z');
  });

  it('skips the database when both lists are empty', async () => {
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/chains'));
    expect(await res.json()).toEqual({ success: true, data: { chains: {}, loads: {} } });
    expect(m.getReadPool).not.toHaveBeenCalled();
  });
});
