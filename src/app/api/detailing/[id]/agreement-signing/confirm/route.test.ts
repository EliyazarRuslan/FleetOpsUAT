import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AuthError, conflict, h, jsonRequest, params, resetHarness, signingRow,
} from '@/server/agreementSigning/testing/routeHarness';

vi.mock('@/lib/auth', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('auth'));
vi.mock('@/server/accessControl', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('access'));
vi.mock('@/lib/db', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('db'));
vi.mock('@/server/agreementSigning/schema', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('schema'));
vi.mock('@/server/agreementSigning/store', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('store'));

import { POST } from './route';

const body = { signPage: 2, box: { x: 318, y: 570, w: 166, h: 110 } };
beforeEach(() => {
  resetHarness();
  h.confirmPlacement.mockResolvedValue(signingRow({ status: 'awaiting', signPage: 2, boxX: 318, boxY: 570, boxW: 166, boxH: 110 }));
});

describe('POST agreement-signing/confirm', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await POST(jsonRequest(body), params())).status).toBe(404);
    expect(h.confirmPlacement).not.toHaveBeenCalled();
  });

  it('passes the access rejection through', async () => {
    h.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await POST(jsonRequest(body), params())).status).toBe(403);
    expect(h.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'upload-attachment', expect.anything());
  });

  it('confirms the active signing with the parsed placement', async () => {
    const res = await POST(jsonRequest(body), params());
    expect(res.status).toBe(200);
    expect(h.confirmPlacement).toHaveBeenCalledWith(h.pool, 'sig1', body, '7');
    expect((await res.json()).data).toMatchObject({ status: 'awaiting', signPage: 2, box: body.box });
  });

  it.each([
    [{ signPage: 0, box: body.box }],
    [{ signPage: 1, box: { ...body.box, w: 0 } }],
    ['not json'],
  ])('400s on an invalid body %#', async bad => {
    expect((await POST(jsonRequest(bad), params())).status).toBe(400);
    expect(h.confirmPlacement).not.toHaveBeenCalled();
  });

  it('404s without an active signing', async () => {
    h.getActiveForJob.mockResolvedValue(null);
    expect((await POST(jsonRequest(body), params())).status).toBe(404);
  });

  it('maps a state conflict to 409 with its code', async () => {
    h.confirmPlacement.mockRejectedValue(conflict());
    const res = await POST(jsonRequest(body), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('AGREEMENT_SIGN_BAD_STATE');
  });
});
