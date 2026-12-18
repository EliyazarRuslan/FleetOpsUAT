import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, getRequest, h, params, resetHarness, signingRow } from '@/server/agreementSigning/testing/routeHarness';

vi.mock('@/lib/auth', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('auth'));
vi.mock('@/server/accessControl', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('access'));
vi.mock('@/lib/db', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('db'));
vi.mock('@/server/agreementSigning/schema', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('schema'));
vi.mock('@/server/agreementSigning/store', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('store'));
vi.mock('@/server/agreementSigning/finishStamp', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('finishStamp'));
vi.mock('@/server/agreementSigning/pageImages', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('pageImages'));
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<object>()), after: (task: () => unknown) => task() }));

import { GET } from './route';

const a4 = { width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 };
beforeEach(() => {
  resetHarness();
  h.getSigningPages.mockResolvedValue([a4, a4]);
  h.finishStamp.mockResolvedValue({ ok: true });
});

describe('GET agreement-signing', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await GET(getRequest(), params())).status).toBe(404);
  });

  it('404s without touching the database when the env flag is off', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', '');
    expect((await GET(getRequest(), params())).status).toBe(404);
    expect(h.ready).not.toHaveBeenCalled();
  });

  it('stores the default Hirer box in unrotated space for a rotated last page', async () => {
    const turned = { width: 842.4, height: 595.44, cropX: 0, cropY: 0, rotate: 90 };
    h.getSigningPages.mockResolvedValue([a4, turned]);
    const { data } = await (await GET(getRequest(), params())).json();
    expect(data.placement.defaultBox.x).toBeCloseTo(162.4);
    expect(data.placement.defaultBox).toMatchObject({ y: 318, w: 110, h: 166 });
  });

  it('shows no signer id or signed time on an unable row', async () => {
    h.getActiveForJob.mockResolvedValue(signingRow({
      status: 'unable', unableReason: 'customer_refused', receivedAt: new Date('2026-12-17T01:15:05Z'),
    }));
    const { data } = await (await GET(getRequest(), params())).json();
    expect(data.active).toMatchObject({ status: 'unable', signedAt: null, signerId: null });
  });

  it('needs detailing view access', async () => {
    h.requireModuleView.mockRejectedValue(new AuthError('Not authenticated', 401));
    expect((await GET(getRequest(), params())).status).toBe(401);
  });

  it('returns the placing signing with previews and the default Hirer box on the last page', async () => {
    const { data } = await (await GET(getRequest(), params())).json();
    expect(data.active).toMatchObject({ id: 'sig1', status: 'placing', box: null });
    expect(h.getReadPool).toHaveBeenCalledOnce();
    expect(h.getPool).not.toHaveBeenCalled();
    expect(data.active).not.toHaveProperty('originalSha256');
    expect(data.placement).toEqual({
      pages: [a4, a4],
      pageImageUrls: ['/api/detailing/JOB-1/agreement-signing/pages/1?v=sig1', '/api/detailing/JOB-1/agreement-signing/pages/2?v=sig1'],
      defaultSignPage: 2,
      defaultBox: { x: 318, y: 570, w: 166, h: 110 },
    });
  });

  it('masks the signer id and leaves placement out once signed', async () => {
    h.getActiveForJob.mockResolvedValue(signingRow({
      status: 'signed', stampStatus: 'done', signerName: 'Tan', signerNricLast4: '123A',
      signatureUrl: '/uploads/signatures/s.png',
    }));
    h.getHistoryForJob.mockResolvedValue([signingRow({ id: 'old', status: 'replaced' })]);
    const { data } = await (await GET(getRequest(), params())).json();
    expect(data.active).toMatchObject({ signerName: 'Tan', signerId: 'XXXXX123A' });
    expect(data.active).not.toHaveProperty('signatureUrl');
    expect(data.active).not.toHaveProperty('signerNricLast4');
    expect(data.placement).toBeNull();
    expect(data.history).toEqual([expect.objectContaining({ id: 'old', status: 'replaced' })]);
    expect(h.finishStamp).not.toHaveBeenCalled();
  });

  it('retries a failed stamp after responding', async () => {
    h.getActiveForJob.mockResolvedValue(signingRow({ status: 'signed', stampStatus: 'failed', updatedAt: new Date(0) }));
    expect((await GET(getRequest(), params())).status).toBe(200);
    expect(h.finishStamp).toHaveBeenCalledWith(h.pool, 'sig1');
  });

  it('still answers when previews cannot be built', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.getSigningPages.mockRejectedValue(new Error('original missing'));
    const res = await GET(getRequest(), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data.placement).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('answers with no active signing', async () => {
    h.getActiveForJob.mockResolvedValue(null);
    const { data } = await (await GET(getRequest(), params())).json();
    expect(data).toEqual({ active: null, history: [], placement: null });
  });
});

it.each(['failed', 'pending'] as const)('leaves fresh %s stamps alone', async stampStatus => {
  h.getActiveForJob.mockResolvedValue(signingRow({ status: 'signed', stampStatus, updatedAt: new Date() }));
  await GET(getRequest(), params());
  expect(h.finishStamp).not.toHaveBeenCalled();
  expect(h.getPool).not.toHaveBeenCalled();
});

it('retries stale pending stamps and exposes the last update for the office', async () => {
  h.getActiveForJob.mockResolvedValue(signingRow({ status: 'signed', stampStatus: 'pending', updatedAt: new Date(0) }));
  const { data } = await (await GET(getRequest(), params())).json();
  expect(h.finishStamp).toHaveBeenCalledWith(h.pool, 'sig1');
  expect(h.getPool).toHaveBeenCalledOnce();
  expect(data.active.updatedAt).toBe(new Date(0).toISOString());
});
