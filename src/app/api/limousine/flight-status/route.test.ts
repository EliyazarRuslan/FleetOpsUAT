import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));

import * as route from './route';

function post(body: unknown) {
  return new NextRequest('http://localhost/api/limousine/flight-status', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const AIRLABS_FLIGHT = {
  response: { flight_iata: 'SQ321', status: 'en-route', dep_iata: 'SIN', arr_iata: 'LHR' },
};

describe('flight-status route', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 1 });
    vi.stubEnv('AIRLABS_API_KEY', 'test-key');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('exposes no GET handler, so a prefetch cannot spend quota or fill the cache', () => {
    expect('GET' in route).toBe(false);
    expect(typeof route.POST).toBe('function');
  });

  it('rejects an unauthenticated caller', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const res = await route.POST(post({ flight: 'SQ321' }));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a malformed flight number', async () => {
    const res = await route.POST(post({ flight: 'nope!' }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns the live status, then serves the repeat from cache', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(AIRLABS_FLIGHT), { status: 200 }));
    const first = await route.POST(post({ flight: 'sq 321' }));
    expect(first.status).toBe(200);
    expect((await first.json()).data.flight).toBe('SQ321');

    const second = await route.POST(post({ flight: 'SQ321' }));
    expect((await second.json()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a provider HTTP error as a failed lookup without caching it', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 500 }));
    const res = await route.POST(post({ flight: 'TR100' }));
    expect(res.status).toBe(502);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 500 }));
    await route.POST(post({ flight: 'TR100' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
