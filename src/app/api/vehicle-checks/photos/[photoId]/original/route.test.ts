import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  perms: new Map<string, boolean>(),
  originalUrl: vi.fn(),
  served: vi.fn(),
}));

vi.mock('@/lib/auth', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth')>()),
  getUserFromRequest: vi.fn(async () => m.user),
}));
vi.mock('@/server/fieldPermissions', async (orig) => ({
  ...(await orig<typeof import('@/server/fieldPermissions')>()),
  getPermissionMap: vi.fn(async () => m.perms),
}));
vi.mock('@/server/vehicleCondition/store.read', () => ({ getConditionPhotoOriginalUrl: m.originalUrl }));
vi.mock('@/server/sharepoint/serve', () => ({ resolveServedBytes: m.served }));

import { GET } from './route';

const PHOTO = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
const URL_ORIG = `/uploads/vehicle-condition/c/mu-1/${PHOTO}.orig.jpg`;
const V2_MARKER = '__system__::__policy__::v2';

const call = (id = PHOTO) => GET(new NextRequest(`http://x/api/vehicle-checks/photos/${id}/original`), {
  params: Promise.resolve({ photoId: id }),
});
const as = (role: string) => { m.user = { userId: 1, email: 'a@b.c', role, branchId: null }; };

beforeEach(() => {
  vi.clearAllMocks();
  m.perms = new Map();
  as('branch_manager');
  m.originalUrl.mockResolvedValue(URL_ORIG);
  m.served.mockResolvedValue({ buffer: Buffer.from([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' });
});

describe('GET /api/vehicle-checks/photos/[photoId]/original', () => {
  it('401 when not signed in', async () => {
    m.user = null;
    expect((await call()).status).toBe(401);
    expect(m.originalUrl).not.toHaveBeenCalled();
  });

  it.each(['super_admin', 'branch_manager', 'cce', 'customer_service', 'rental_officer', 'traffic_controller', 'recovery_team'])(
    'legacy mode: %s may download',
    async (role) => {
      as(role);
      expect((await call()).status).toBe(200);
    },
  );

  it.each(['ccr', 'srt', 'driver', 'finance', 'wash_vendor'])('legacy mode: %s is 403', async (role) => {
    as(role);
    expect((await call()).status).toBe(403);
    expect(m.originalUrl).not.toHaveBeenCalled();
  });

  it('v2 mode: deny-by-default without a grant, allowed with one; super_admin always', async () => {
    m.perms = new Map([[V2_MARKER, true]]);
    expect((await call()).status).toBe(403);
    m.perms = new Map([[V2_MARKER, true], ['branch_manager::vehicle-checks::__module__', true]]);
    expect((await call()).status).toBe(200);
    m.perms = new Map([[V2_MARKER, true]]);
    as('super_admin');
    expect((await call()).status).toBe(200);
  });

  it('streams the original privately as a non-sniffable attachment', async () => {
    const res = await call();
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="${PHOTO}.orig.jpg"`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));
    expect(m.served).toHaveBeenCalledWith({ appUrl: URL_ORIG });
  });

  it('400 on a non-uuid id; 404 when unknown, unsafe or not an original', async () => {
    expect((await call('../etc')).status).toBe(400);
    m.originalUrl.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(404);
    m.originalUrl.mockResolvedValueOnce('javascript:alert(1)');
    expect((await call()).status).toBe(404);
    m.originalUrl.mockResolvedValueOnce('/uploads/vehicle-condition/c/mu-1/x.jpg');
    expect((await call()).status).toBe(404);
    m.served.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(404);
  });
});
