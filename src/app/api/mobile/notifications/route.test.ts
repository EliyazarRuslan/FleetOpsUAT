import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getMobileUserFromRequest: vi.fn(), listNotifications: vi.fn() }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/notifications/store', () => ({
  listNotifications: m.listNotifications,
  isMissingTable: (e: unknown) => (e as { number?: number })?.number === 208,
}));

import { GET } from './route';

const req = () => new NextRequest('http://x/api/mobile/notifications');

beforeEach(() => {
  vi.clearAllMocks();
  process.env.VAPID_PUBLIC_KEY = 'BPub';
  process.env.VAPID_PRIVATE_KEY = 'priv';
  process.env.VAPID_SUBJECT = 'mailto:ops@example.com';
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1' });
});

describe('GET /api/mobile/notifications', () => {
  it('lists the caller’s alerts with the public key only (never the private one)', async () => {
    m.listNotifications.mockResolvedValue({ items: [{ id: 1, title: 'New job' }], unread: 1 });
    const body = await (await GET(req())).json();
    expect(m.listNotifications).toHaveBeenCalledWith('mu-1');
    expect(body.data).toMatchObject({ unread: 1, ready: true, push: { configured: true, publicKey: 'BPub' } });
    expect(JSON.stringify(body)).not.toContain('priv');
  });

  it('before the migration: empty list, ready false, still 200', async () => {
    m.listNotifications.mockRejectedValue(Object.assign(new Error('x'), { number: 208 }));
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ items: [], unread: 0, ready: false });
  });
});
