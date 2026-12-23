import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({ hash: 'hash:old-password', mustChange: false, sign: vi.fn() }));
vi.mock('@/lib/auth', () => ({
 AuthError: class AuthError extends Error {},
 requireRole: async () => ({ userId: 1, email: 'user@test.com' }),
 getUserFromRequest: async () => ({ userId: 1, email: 'user@test.com' }),
 hashPassword: async (s: string) => `hash:${s}`,
 comparePassword: async (s: string, h: string) => h === `hash:${s}`,
}));
vi.mock('@/lib/mobile-auth', () => ({ signMobileToken: m.sign, comparePassword: async (s: string, h: string) => h === `hash:${s}` }));
vi.mock('@/server/db', () => ({ db: { mobileUser: {
 findUnique: async () => ({ id: 'm1', email: 'user@test.com', active: true, role: 'FIELD_OFFICER', passwordHash: 'hash:old-password' }),
 update: async () => ({}),
} } }));
vi.mock('@/lib/rate-limit', () => ({
 peekRateLimit: async () => ({ allowed: true }),
 checkRateLimit: async () => ({ allowed: true }),
 resetRateLimit: async () => {},
}));
vi.mock('@/server/audit', () => ({ logActionAudit: async () => {} }));
vi.mock('@/lib/db', () => ({ getPool: async () => pool, getReadPool: async () => pool, sql: { Int: 'int', Bit: 'bit', VarChar: () => 'text', NVarChar: () => 'text' } }));
const pool = { request: () => {
 const inputs: Record<string, unknown> = {};
 return { input(name: string, _type: unknown, value: unknown) { inputs[name] = value; return this; }, query: async (sql: string) => {
  if (sql.includes('UPDATE users')) { m.hash = String(inputs.hash); m.mustChange = !!inputs.mcp; return { rowsAffected: [1] }; }
  return { recordset: [{ id: 1, email: 'user@test.com', role: 'driver', status: 'active', password_hash: m.hash, must_change_password: m.mustChange }] };
 } };
} };
import { POST as mobileLogin } from './route';
import { POST as reset } from '@/app/api/settings/users/[id]/reset-password/route';
import { POST as change } from '@/app/api/auth/change-password/route';
function req(body: unknown) { return new NextRequest('http://localhost/api/test', { method: 'POST', body: JSON.stringify(body) }); }
async function login(password: string) { return mobileLogin(req({ email: 'user@test.com', password })); }
beforeEach(() => { m.hash = 'hash:old-password'; m.mustChange = false; m.sign.mockResolvedValue('jwt'); });
it.each(['reset', 'change'])('%s immediately replaces the mobile credential despite a stale mobile hash', async (operation) => {
 const result = operation === 'reset'
 ? await reset(req({ password: 'new-password' }), { params: Promise.resolve({ id: '1' }) })
 : await change(req({ currentPassword: 'old-password', newPassword: 'new-password' }));
 expect(result.status).toBe(200);
 expect(m.hash).toBe('hash:new-password');
 expect((await login('old-password')).status).toBe(401);
 expect((await login('new-password')).status).toBe(200);
});
it('requires the forced password change before mobile password login', async () => {
 await reset(req({ password: 'new-password', requireChange: true }), { params: Promise.resolve({ id: '1' }) });
 expect((await login('new-password')).status).toBe(401);
});
