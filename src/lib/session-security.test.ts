import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({ account: {} as Record<string, unknown>, mobile: {} as Record<string, unknown> }));
vi.mock('@/lib/db', () => ({ getPool: async () => pool, getReadPool: async () => pool, sql: { Int: 'int', NVarChar: () => 'text' } }));
vi.mock('@/server/db', () => ({ db: { mobileUser: { findUnique: async () => m.mobile } } }));
const pool = { request: () => ({ input() { return this; }, query: async () => ({ recordset: [m.account] }) }) };
import { signToken, getUserFromRequest } from './auth';
import { signMobileToken, getMobileUserFromRequest } from './mobile-auth';
import type { MobileUser } from '@prisma/client';
beforeEach(() => {
  vi.stubEnv('JWT_SECRET', 's'.repeat(40));
  m.account = { id: 1, email: 'a@b.com', role: 'super_admin', roles: 'super_admin', branch_id: null, status: 'active', password_hash: 'old-hash' };
  m.mobile = { id: 'm1', email: 'a@b.com', role: 'super_admin', passwordHash: 'mobile-hash', active: true };
});
async function webRequest() {
 const token = await signToken({ userId: 1, email: 'a@b.com', role: 'super_admin', branchId: null });
 return new NextRequest('http://localhost', { headers: { cookie: `fleetops_token=${token}` } });
}
it('rejects already-issued web sessions after suspension', async () => {
 const req = await webRequest(); m.account.status = 'inactive'; expect(await getUserFromRequest(req)).toBeNull();
});
it('uses current roles after demotion', async () => {
 const req = await webRequest(); m.account.role = 'driver'; m.account.roles = 'driver';
 expect(await getUserFromRequest(req)).toMatchObject({ role: 'driver', roles: ['driver'] });
});
it('revokes web sessions when the password changes', async () => {
 const req = await webRequest(); m.account.password_hash = 'new-hash'; expect(await getUserFromRequest(req)).toBeNull();
});
it('revokes linked mobile sessions when the web password changes', async () => {
 const token = await signMobileToken(m.mobile as unknown as MobileUser); m.account.password_hash = 'new-hash';
 expect(await getMobileUserFromRequest(new NextRequest('http://localhost', { headers: { authorization: `Bearer ${token}` } }))).toBeNull();
});
it('removes mirrored admin authority after web demotion', async () => {
 const token = await signMobileToken(m.mobile as unknown as MobileUser); m.account.role = 'driver'; m.account.roles = 'driver';
 expect(await getMobileUserFromRequest(new NextRequest('http://localhost', { headers: { authorization: `Bearer ${token}` } }))).toMatchObject({ role: 'FIELD_OFFICER' });
});
