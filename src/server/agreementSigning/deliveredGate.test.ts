import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from './testing/routeHarness';

const m = vi.hoisted(() => ({ ready: vi.fn(), active: vi.fn() }));
vi.mock('./schema', () => ({ agreementSigningReady: (...a: unknown[]) => m.ready(...a) }));
vi.mock('./store', () => ({ getActiveForJob: (...a: unknown[]) => m.active(...a) }));

import { signingBlocksDelivery, signRequiredResponse } from './deliveredGate';

const pool = {} as never;
const openRental = { scope: 'Open Rental', workshop: 'Customer' };

beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockResolvedValue(true);
  m.active.mockResolvedValue(signingRow({ status: 'awaiting' }));
});
afterEach(() => vi.unstubAllEnvs());

describe('signingBlocksDelivery', () => {
  it('blocks an Open Rental or Open-Close leg while the agreement awaits a signature', async () => {
    expect(await signingBlocksDelivery(pool, 'J1', openRental)).toBe(true);
    expect(await signingBlocksDelivery(pool, 'J1', { scope: 'Open-Close Rental' })).toBe(true);
    expect(m.active).toHaveBeenCalledWith(pool, 'J1');
  });

  it.each(['placing', 'signed', 'unable'] as const)('lets %s through', async status => {
    m.active.mockResolvedValue(signingRow({ status }));
    expect(await signingBlocksDelivery(pool, 'J1', openRental)).toBe(false);
  });

  it('lets a job without a signing through', async () => {
    m.active.mockResolvedValue(null);
    expect(await signingBlocksDelivery(pool, 'J1', openRental)).toBe(false);
  });

  it('never looks on other legs', async () => {
    expect(await signingBlocksDelivery(pool, 'J1', { scope: 'Close Rental' })).toBe(false);
    expect(await signingBlocksDelivery(pool, 'J1', { scope: 'Detailing' })).toBe(false);
    expect(m.ready).not.toHaveBeenCalled();
  });

  it('is off when the flag or schema is off', async () => {
    m.ready.mockResolvedValue(false);
    expect(await signingBlocksDelivery(pool, 'J1', openRental)).toBe(false);
    expect(m.active).not.toHaveBeenCalled();
  });

  it('answers with the agreed copy and code', async () => {
    const res = signRequiredResponse();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, error: 'Customer must sign the rental agreement.', code: 'AGREEMENT_SIGN_REQUIRED',
    });
  });
});
