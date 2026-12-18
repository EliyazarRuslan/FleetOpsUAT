// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/mobile/client')>()),
  mobileApi: { post: vi.fn() },
  getMobileToken: vi.fn(() => null),
}));
vi.mock('./uploadDetailingPhotos', () => ({ uploadDetailingPhotos: vi.fn(async () => []) }));

import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { agreementHoldOf, useVisitMilestones, type MilestoneDeps } from './useVisitMilestones';

const order: string[] = [];
const post = () => vi.mocked(mobileApi.post);

function deps(agreement?: MilestoneDeps['agreement']): MilestoneDeps {
  return {
    assignmentId: 'job-1', homePath: '/m/assignments', replace: vi.fn(),
    form: { vehicleNumber: 'SBA1234A', remarks: '', actionTaken: '' },
    photos: [], setPhotos: vi.fn(), workshopPairs: [], setWorkshopPairs: vi.fn(),
    visit: { collected: null, returned: null, delivered: null },
    setVisitCollected: vi.fn(), setVisitReturned: vi.fn(), setVisitDelivered: vi.fn(), setReopenStatus: vi.fn(),
    setScopeCompleted: vi.fn(), setSubmitError: vi.fn(), applyNextVisit: vi.fn(),
    openCloseVisit: false, scopeCompleted: false, majorClaimStamp: () => ({}),
    ...(agreement ? { agreement } : {}),
  };
}

beforeEach(() => {
  post().mockReset();
  order.length = 0;
  post().mockImplementation(async (url: string) => {
    order.push(`post ${url.split('/').at(-1)}`);
    return { delivered: true };
  });
});

describe('Delivered with a queued agreement signature', () => {
  it('sends the signature before posting Delivered', async () => {
    const beforeDelivered = vi.fn(async () => {
      order.push('flush');
      return 'clear' as const;
    });
    const d = deps({ pending: 'sign', beforeDelivered });
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(order).toEqual(['flush', 'post delivered', 'post save']);
    expect(d.setVisitDelivered).toHaveBeenCalledWith(true);
    expect(result.current.agreementHold).toBeNull();
  });

  it('signature still on the phone: no Delivered post, hold "uploading"', async () => {
    const d = deps({ pending: 'sign', beforeDelivered: vi.fn(async () => 'pending' as const) });
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(post()).not.toHaveBeenCalled();
    expect(result.current.agreementHold).toBe('uploading');
    expect(result.current.busy.delivering).toBe(false);
    expect(d.setVisitDelivered).not.toHaveBeenCalled();
  });

  it('server 409 SIGNATURE_PENDING / AGREEMENT_SIGN_REQUIRED with a queued sign → "uploading", not the generic error', async () => {
    for (const code of ['SIGNATURE_PENDING', 'AGREEMENT_SIGN_REQUIRED']) {
      post().mockRejectedValueOnce(new MobileApiError('nope', 409, code));
      const d = deps({ pending: 'sign', beforeDelivered: vi.fn(async () => 'clear' as const) });
      const { result } = renderHook(() => useVisitMilestones(d));
      await act(async () => { await result.current.handleDelivered(); });
      expect(result.current.agreementHold).toBe('uploading');
      expect(d.setSubmitError).toHaveBeenCalledTimes(1);
    }
  });

  it('no queued sign and the server wants one → "required"; a retry clears it', async () => {
    post().mockRejectedValueOnce(new MobileApiError('Customer must sign', 409, 'AGREEMENT_SIGN_REQUIRED'));
    const d = deps({ pending: null, beforeDelivered: vi.fn(async () => 'clear' as const) });
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(result.current.agreementHold).toBe('required');
    await act(async () => { await result.current.handleDelivered(); });
    expect(result.current.agreementHold).toBeNull();
  });
});

describe('agreementHoldOf', () => {
  it('only 409s with an agreement code', () => {
    expect(agreementHoldOf(new MobileApiError('x', 409, 'PREOPEN_REQUIRED'), true)).toBeNull();
    expect(agreementHoldOf(new MobileApiError('x', 500, 'SIGNATURE_PENDING'), true)).toBeNull();
    expect(agreementHoldOf(new Error('x'), true)).toBeNull();
    expect(agreementHoldOf(new MobileApiError('x', 409, 'SIGNATURE_PENDING'), false)).toBe('uploading');
    expect(agreementHoldOf(new MobileApiError('x', 409, 'toString'), false)).toBeNull();
  });
});
