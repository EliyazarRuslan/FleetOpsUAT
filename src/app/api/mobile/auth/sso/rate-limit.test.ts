import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const user = { id: 'm1', active: true, email: 'driver@example.com', role: 'FIELD_OFFICER' };
vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(),
  jwtVerify: async () => ({ payload: { tid: 'tenant', email: user.email } }),
}));
vi.mock('@/server/db', () => ({ db: { mobileUser: { findUnique: async () => user, upsert: async () => user } } }));
vi.mock('@/server/sessionAccount', () => ({
  getLinkedWebAccount: async () => ({ full_name: 'Driver' }),
  canAccessMobileApp: () => true,
  currentMobileRole: () => user.role,
}));
vi.mock('@/lib/mobile-auth', () => ({ signMobileToken: async () => 'token' }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('allows 60 mobile SSO requests on one IP and blocks the 61st', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubEnv('AZURE_AD_TENANT_ID', 'tenant');
  vi.stubEnv('AZURE_AD_CLIENT_ID', 'client');
  const { POST } = await import('./route');
  const login = () => POST(new NextRequest('https://fleet.example/api/mobile/auth/sso', {
    method: 'POST', headers: { 'x-forwarded-for': '192.0.2.5' }, body: JSON.stringify({ idToken: 'token' }),
  }));

  for (let i = 0; i < 60; i++) expect((await login()).status).toBe(200);
  const blocked = await login();
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get('Retry-After')).toBe('900');
  expect((await blocked.json()).error).toBe('Too many SSO attempts. Try again later.');
});
