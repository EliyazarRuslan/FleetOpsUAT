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

beforeEach(() => {
  resetHarness();
  h.getActiveForJob.mockResolvedValue(signingRow({ status: 'signed', signerName: 'Tan' }));
  h.voidSigning.mockResolvedValue(signingRow({ status: 'voided', voidReason: 'Wrong customer' }));
});

describe('POST agreement-signing/void', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await POST(jsonRequest({ reason: 'Wrong customer' }), params())).status).toBe(404);
  });

  it('requires the sensitive void-agreement action', async () => {
    h.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await POST(jsonRequest({ reason: 'Wrong customer' }), params())).status).toBe(403);
    expect(h.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'void-agreement',
      { legacyRoles: ['super_admin', 'branch_manager'] });
    expect(h.voidSigning).not.toHaveBeenCalled();
  });

  it('voids with the trimmed reason', async () => {
    const res = await POST(jsonRequest({ reason: '  Wrong customer ' }), params());
    expect(res.status).toBe(200);
    expect(h.voidSigning).toHaveBeenCalledWith(h.pool, 'sig1', 'Wrong customer', '7');
    expect((await res.json()).data).toMatchObject({ status: 'voided', voidReason: 'Wrong customer' });
  });

  it.each([{}, { reason: 'no' }, { reason: 'x'.repeat(301) }])('400s on reason %#', async body => {
    expect((await POST(jsonRequest(body), params())).status).toBe(400);
    expect(h.voidSigning).not.toHaveBeenCalled();
  });

  it('maps a state conflict to 409 with its code', async () => {
    h.voidSigning.mockRejectedValue(conflict());
    const res = await POST(jsonRequest({ reason: 'Wrong customer' }), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('AGREEMENT_SIGN_BAD_STATE');
  });
});
