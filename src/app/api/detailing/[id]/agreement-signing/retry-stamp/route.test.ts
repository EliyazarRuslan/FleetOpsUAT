import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, h, jsonRequest, params, resetHarness, signingRow } from '@/server/agreementSigning/testing/routeHarness';

vi.mock('@/lib/auth', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('auth'));
vi.mock('@/server/accessControl', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('access'));
vi.mock('@/lib/db', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('db'));
vi.mock('@/server/agreementSigning/schema', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('schema'));
vi.mock('@/server/agreementSigning/store', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('store'));
vi.mock('@/server/agreementSigning/finishStamp', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('finishStamp'));

import { POST } from './route';

beforeEach(() => {
  resetHarness();
  h.getActiveForJob.mockResolvedValue(signingRow({ status: 'signed', stampStatus: 'failed' }));
  h.finishStamp.mockResolvedValue({ ok: true });
});

describe('POST agreement-signing/retry-stamp', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await POST(jsonRequest({}), params())).status).toBe(404);
  });

  it('passes the access rejection through', async () => {
    h.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await POST(jsonRequest({}), params())).status).toBe(403);
    expect(h.finishStamp).not.toHaveBeenCalled();
  });

  it('stamps again and reports the outcome', async () => {
    expect((await POST(jsonRequest({}), params())).status).toBe(200);
    expect(h.finishStamp).toHaveBeenCalledWith(h.pool, 'sig1');
    h.finishStamp.mockResolvedValue({ ok: false });
    const res = await POST(jsonRequest({}), params());
    expect(res.status).toBe(502);
    expect((await res.json()).data).toEqual({ ok: false });
  });

  it.each([
    signingRow({ status: 'awaiting' }),
    signingRow({ status: 'signed', stampStatus: 'done' }),
  ])('409s when nothing is waiting for a stamp %#', async row => {
    h.getActiveForJob.mockResolvedValue(row);
    const res = await POST(jsonRequest({}), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('AGREEMENT_SIGN_BAD_STATE');
    expect(h.finishStamp).not.toHaveBeenCalled();
  });
});
