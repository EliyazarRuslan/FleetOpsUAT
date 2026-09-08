import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { MobileUser } from '@prisma/client';

// Keep mssql / Prisma out of this test — only the jose paths matter here.
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), sql: {} }));
vi.mock('@/server/db', () => ({ db: {} }));

import { signToken, verifyToken } from './auth';
import { signMobileToken, verifyMobileToken } from './mobile-auth';

const mobileUser = { id: 'mu_1', email: 'ccr@goldbell.com.sg', role: 'FIELD_OFFICER' } as unknown as MobileUser;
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
});
