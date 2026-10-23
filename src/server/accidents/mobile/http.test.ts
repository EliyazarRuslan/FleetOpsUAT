import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ user: vi.fn(), schema: vi.fn(), limit: vi.fn() }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({}) }));
vi.mock('../schema', () => ({ hasAccidentManagementSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));

import { AccidentError } from '../errors';
import { PiiKeyError } from '@/server/pii/nricCrypto';
import { mobileAccidentRoute, rateLimited } from './http';

const req = () => new NextRequest('http://x/api/mobile/accidents');
const run = (h: () => Promise<Response>) => mobileAccidentRoute(req(), 'test', h as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
  m.user.mockResolvedValue({ id: 'mu-1' });
  m.schema.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('mobileAccidentRoute', () => {
  it('401 without a mobile session', async () => {
    m.user.mockResolvedValue(null);
    expect((await run(async () => new Response())).status).toBe(401);
  });

  it('404 when the flag is off or the schema is missing — the surface does not exist', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect((await run(async () => new Response())).status).toBe(404);
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    m.schema.mockResolvedValue(false);
    expect((await run(async () => new Response())).status).toBe(404);
  });

  it('maps store errors, a missing key and unknown failures', async () => {
    const issues = [{ path: 'driver.nric', message: 'Enter a valid NRIC / FIN' }];
    const res = await run(async () => { throw new AccidentError('INVALID', 'The statement is incomplete', issues); });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID', issues });
    expect((await run(async () => { throw new PiiKeyError('x'); })).status).toBe(503);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = await run(async () => { throw new Error('SELECT secret'); });
    expect(boom.status).toBe(500);
    expect(JSON.stringify(await boom.json())).not.toContain('secret');
    err.mockRestore();
  });
});

describe('rateLimited', () => {
  it('429 with Retry-After over the limit', async () => {
    m.limit.mockResolvedValue({ allowed: false, resetIn: 4200 });
    const res = await rateLimited('sign', 'mu-1', { max: 1, windowMs: 1000 });
    expect(res?.status).toBe(429);
    expect(res?.headers.get('Retry-After')).toBe('5');
    expect(m.limit).toHaveBeenCalledWith('mobile-accident-sign:mu-1', { max: 1, windowMs: 1000 });
    m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
    expect(await rateLimited('sign', 'mu-1', { max: 1, windowMs: 1000 })).toBeNull();
  });
});

describe('unsupported images (L2)', () => {
  it('UnsupportedImageError is a 415 UNSUPPORTED on both surfaces', async () => {
    const { UnsupportedImageError } = await import('@/server/vehicleCondition/stamp');
    const { errorResponse } = await import('./http');
    const { webErrorResponse } = await import('../web/http');
    for (const res of [errorResponse(new UnsupportedImageError('nope'), 'x'), webErrorResponse(new UnsupportedImageError('nope'), 'x')]) {
      expect(res.status).toBe(415);
      expect((await res.json()).code).toBe('UNSUPPORTED');
    }
  });
});
