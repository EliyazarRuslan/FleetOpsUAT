import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(), checkRateLimit: vi.fn(),
  saveSubscription: vi.fn(), deleteSubscription: vi.fn(), hasSubscription: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/server/notifications/store', () => ({
  saveSubscription: m.saveSubscription,
  deleteSubscription: m.deleteSubscription,
  hasSubscription: m.hasSubscription,
  isMissingTable: (e: unknown) => (e as { number?: number })?.number === 208,
}));

import { DELETE, POST, PUT } from './route';

const req = (method: string, body: unknown) => new NextRequest('http://x/api/mobile/push', {
  method, headers: { 'content-type': 'application/json', 'user-agent': 'iPhone' }, body: JSON.stringify(body),
});
const SUB = { endpoint: 'https://web.push.apple.com/QGx3', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.VAPID_PUBLIC_KEY = 'pub';
  process.env.VAPID_PRIVATE_KEY = 'priv';
  process.env.VAPID_SUBJECT = 'mailto:ops@example.com';
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'e@x.com', fullName: 'Effendy' });
  m.checkRateLimit.mockResolvedValue({ allowed: true });
  m.saveSubscription.mockResolvedValue(undefined);
  m.deleteSubscription.mockResolvedValue(undefined);
  m.hasSubscription.mockResolvedValue(true);
});

describe('POST /api/mobile/push (turn alerts on)', () => {
  it('saves the subscription for the caller', async () => {
    const res = await POST(req('POST', SUB));
    expect(res.status).toBe(200);
    expect(m.saveSubscription).toHaveBeenCalledWith('mu-1', {
      endpoint: SUB.endpoint, p256dh: SUB.keys.p256dh, auth: SUB.keys.auth, userAgent: 'iPhone',
    });
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/x',          // not https
    'https://10.88.0.69:4010/api/anything',           // internal host (SSRF)
    'https://fcm.googleapis.com.evil.example/x',      // look-alike host
    'https://fcm.googleapis.com:8443/x',              // odd port
  ])('refuses %s — the server would POST there', async (endpoint) => {
    const res = await POST(req('POST', { ...SUB, endpoint }));
    expect(res.status).toBe(400);
    expect(m.saveSubscription).not.toHaveBeenCalled();
  });

  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://web.push.apple.com/QGx3',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-sg2p.notify.windows.com/w/?token=x',
  ])('accepts the real push service %s', async (endpoint) => {
    const res = await POST(req('POST', { ...SUB, endpoint }));
    expect(res.status).toBe(200);
  });

  it('503 with a code when this server has no push keys', async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    const res = await POST(req('POST', SUB));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('PUSH_NOT_CONFIGURED');
  });

  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req('POST', SUB))).status).toBe(401);
  });
});

describe('DELETE / PUT', () => {
  it('turning off only removes the caller’s own subscription', async () => {
    await DELETE(req('DELETE', { endpoint: SUB.endpoint }));
    expect(m.deleteSubscription).toHaveBeenCalledWith(SUB.endpoint, 'mu-1');
  });

  it('PUT answers whether this phone is still on; false before the migration', async () => {
    expect((await (await PUT(req('PUT', { endpoint: SUB.endpoint }))).json()).data).toEqual({ on: true });
    m.hasSubscription.mockRejectedValue(Object.assign(new Error('x'), { number: 208 }));
    expect((await (await PUT(req('PUT', { endpoint: SUB.endpoint }))).json()).data).toEqual({ on: false });
  });
});
