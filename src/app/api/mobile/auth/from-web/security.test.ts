import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({
  upsert: vi.fn(),
  find: vi.fn(),
  linked: vi.fn(),
  access: vi.fn(),
  sign: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: async () => ({ userId: 1, email: 'a@b.com', role: 'driver' }) }));
vi.mock('@/lib/mobile-auth', () => ({ signMobileToken: m.sign }));
vi.mock('@/server/db', () => ({ db: { mobileUser: { upsert: m.upsert, findUnique: m.find } } }));
vi.mock('@/server/sessionAccount', () => ({
  canAccessMobileApp: m.access,
  getLinkedWebAccount: m.linked,
}));
vi.mock('@/lib/db', () => ({ getPool: async () => ({ request: () => ({ input() { return this; }, query: async () => ({ recordset: [] }) }) }), sql: { Int: 'int' } }));
import { GET } from './route';
beforeEach(() => {
  vi.clearAllMocks();
  m.linked.mockResolvedValue({ status: 'active', role: 'driver', roles: 'driver' });
  m.access.mockReturnValue(true);
  m.find.mockResolvedValue({ active: false });
  m.upsert.mockResolvedValue({ active: false });
});
it('does not mutate or issue tokens for a suspended mobile account', async () => {
 const response = await GET(new NextRequest('http://localhost/api/mobile/auth/from-web'));
 expect(response.status).toBe(401); expect(m.upsert).not.toHaveBeenCalled(); expect(m.sign).not.toHaveBeenCalled();
});

it('does not bridge a web role without mobile access', async () => {
  m.access.mockReturnValue(false);
  m.find.mockResolvedValue(null);
  const response = await GET(new NextRequest('http://localhost/api/mobile/auth/from-web'));
  expect(response.status).toBe(403);
  expect(m.upsert).not.toHaveBeenCalled();
  expect(m.sign).not.toHaveBeenCalled();
});
