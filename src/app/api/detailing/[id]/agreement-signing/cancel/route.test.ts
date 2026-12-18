import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, conflict, h, jsonRequest, params, resetHarness } from '@/server/agreementSigning/testing/routeHarness';

vi.mock('@/lib/auth', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('auth'));
vi.mock('@/server/accessControl', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('access'));
vi.mock('@/lib/db', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('db'));
vi.mock('@/server/agreementSigning/schema', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('schema'));
vi.mock('@/server/agreementSigning/store', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('store'));

import { POST } from './route';

beforeEach(() => {
  resetHarness();
  h.cancelPlacing.mockResolvedValue(undefined);
});

describe('POST agreement-signing/cancel', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await POST(jsonRequest({}), params())).status).toBe(404);
    expect(h.cancelPlacing).not.toHaveBeenCalled();
  });

  it('passes the access rejection through', async () => {
    h.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await POST(jsonRequest({}), params())).status).toBe(403);
  });

  it('cancels the active placing signing', async () => {
    const res = await POST(jsonRequest({}), params());
    expect(res.status).toBe(200);
    expect(h.cancelPlacing).toHaveBeenCalledWith(h.pool, 'sig1', '7');
  });

  it('maps a state conflict to 409 with its code', async () => {
    h.cancelPlacing.mockRejectedValue(conflict());
    const res = await POST(jsonRequest({}), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('AGREEMENT_SIGN_BAD_STATE');
  });
});
