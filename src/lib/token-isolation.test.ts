import { describe, it, expect, vi, beforeAll } from 'vitest';
import { SignJWT } from 'jose';
import type { MobileUser } from '@prisma/client';

// Keep mssql / Prisma out of this test — only the jose paths matter here.
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), sql: {} }));
vi.mock('@/server/sessionAccount', async (original) => ({
  ...await original<object>(),
  getSessionAccount: async () => ({ id: 1, email: 'a@b.com', role: 'manager', branch_id: null, status: 'active', password_hash: 'web-hash' }),
  getLinkedWebAccount: async () => null,
}));
vi.mock('@/server/db', () => ({ db: {} }));

import { signToken, verifyToken } from './auth';
import { signMobileToken, verifyMobileToken } from './mobile-auth';

const mobileUser = { id: 'mu_1', email: 'ccr@goldbell.com.sg', role: 'FIELD_OFFICER', active: true, passwordHash: 'mobile-hash' } as unknown as MobileUser;
const webUser = { userId: 1, email: 'a@b.com', role: 'manager' as const, branchId: null };

beforeAll(() => {
  process.env.JWT_SECRET = 'web-secret-web-secret-web-secret-web-secret';
  // Worst case: dev fallback where both sides share one secret.
  delete process.env.MOBILE_JWT_SECRET;
});

describe('web ↔ mobile token isolation', () => {
  it('web verify rejects a mobile token even when the secret is shared', async () => {
    const token = await signMobileToken(mobileUser);
    expect(await verifyToken(token)).toBeNull();
  });

  it('mobile verify rejects a web token', async () => {
    const token = await signToken(webUser);
    expect(await verifyMobileToken(token)).toBeNull();
  });

  it('web verify still accepts a web token', async () => {
    const token = await signToken(webUser);
    expect((await verifyToken(token))?.userId).toBe(1);
  });

  it('mobile verify still accepts a mobile token', async () => {
    const token = await signMobileToken(mobileUser);
    expect((await verifyMobileToken(token))?.sub).toBe('mu_1');
  });

  it('rejects an alg=none token on both sides', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ userId: 1, email: 'a@b.com', role: 'super_admin', type: 'mobile', sub: 'mu_1' })).toString('base64url');
    const forged = `${header}.${body}.`;
    expect(await verifyToken(forged)).toBeNull();
    expect(await verifyMobileToken(forged)).toBeNull();
  });

  it('web verify rejects a JWT_SECRET-signed token that is not a session (SSO state shape)', async () => {
    // Mirrors src/app/api/auth/sso/route.ts signState(): a short-lived JWT
    // handed to ANY unauthenticated caller as a redirect `state` param. It must
    // never be accepted as a web session just because it shares the secret.
    const token = await new SignJWT({ redirect: '/' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));
    expect(await verifyToken(token)).toBeNull();
  });

  it('web verify rejects a session token missing role', async () => {
    const token = await new SignJWT({ userId: 1, email: 'a@b.com' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));
    expect(await verifyToken(token)).toBeNull();
  });

  it('web verify rejects a token signed with a different secret', async () => {
    const token = await new SignJWT({ userId: 1, email: 'a@b.com', role: 'manager' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(new TextEncoder().encode('x'.repeat(32)));
    expect(await verifyToken(token)).toBeNull();
  });

  it('mobile verify rejects a token signed with a different secret', async () => {
    const token = await new SignJWT({ sub: 'mu_1', email: 'a@b.com', role: 'FIELD_OFFICER', type: 'mobile' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('30d')
      .sign(new TextEncoder().encode('x'.repeat(32)));
    expect(await verifyMobileToken(token)).toBeNull();
  });

  it('web verify rejects an expired session token', async () => {
    const token = await new SignJWT({ userId: 1, email: 'a@b.com', role: 'manager' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('-1s')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));
    expect(await verifyToken(token)).toBeNull();
  });
});
