import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ limit: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));

import { VITALS_LOG_TAG as LOG_TAG } from '@/lib/perf/vitalsPayload';
import { POST } from './route';

const post = (body: string, headers: Record<string, string> = {}) =>
  POST(new NextRequest('http://x/api/vitals', { method: 'POST', body, headers }));

const good = JSON.stringify({ name: 'LCP', value: 2100, rating: 'good', page: '/m/jobs', net: '4g' });

let info: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  m.limit.mockReset().mockResolvedValue({ allowed: true });
  info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  info.mockRestore();
});

describe('POST /api/vitals', () => {
  it('logs one tagged JSON line for a valid metric and answers 204', async () => {
    const res = await post(good);
    expect(res.status).toBe(204);
    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0][0]);
    expect(line.startsWith(`${LOG_TAG} `)).toBe(true);
    const logged = JSON.parse(line.slice(LOG_TAG.length + 1));
    expect(logged).toMatchObject({ name: 'LCP', value: 2100, rating: 'good', page: '/m/jobs', surface: 'mobile', net: '4g' });
    expect(typeof logged.at).toBe('string');
  });

  it('drops invalid payloads without logging', async () => {
    for (const body of ['not json', '{}', JSON.stringify({ name: 'LCP', value: 1, rating: 'good', page: '/<x>' })]) {
      const res = await post(body);
      expect(res.status).toBe(204);
    }
    expect(info).not.toHaveBeenCalled();
  });

  it('drops oversized bodies before parsing', async () => {
    const res = await post(JSON.stringify({ pad: 'x'.repeat(2000) }));
    expect(res.status).toBe(204);
    expect(info).not.toHaveBeenCalled();
  });

  it('drops an oversized chunked body (no Content-Length) without buffering it whole', async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(512).fill(32));
      },
    });
    const req = new NextRequest('http://x/api/vitals', {
      method: 'POST',
      body: endless,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);
    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(info).not.toHaveBeenCalled();
    expect(pulled).toBeLessThan(10);
  });

  it('re-normalises the page server-side so a hostile client cannot log ids', async () => {
    await post(JSON.stringify({ name: 'LCP', value: 1, rating: 'good', page: '/fleet/SNL451C' }));
    const line = String(info.mock.calls[0][0]);
    expect(line).toContain('"page":"/fleet/:id"');
    expect(line).not.toContain('SNL451C');
  });

  it('drops reports past the per-IP limit', async () => {
    m.limit.mockResolvedValue({ allowed: false });
    const res = await post(good, { 'x-forwarded-for': '10.0.0.9' });
    expect(res.status).toBe(204);
    expect(info).not.toHaveBeenCalled();
    expect(m.limit).toHaveBeenCalledWith(expect.stringMatching(/^vitals:ip:/), expect.objectContaining({ max: 600 }));
  });
});
