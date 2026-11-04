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
import { useVisitMilestones, type MilestoneDeps } from './useVisitMilestones';

const BLOCK = 'SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed. Ask the office to finish the pre-open QC.';

function deps(): MilestoneDeps {
  return {
    assignmentId: 'job-1',
    homePath: '/m/assignments',
    replace: vi.fn(),
    form: { vehicleNumber: 'SBA1234A', remarks: '', actionTaken: '' },
    photos: [],
    setPhotos: vi.fn(),
    workshopPairs: [],
    setWorkshopPairs: vi.fn(),
    visit: { collected: null, returned: null, delivered: null },
    setVisitCollected: vi.fn(),
    setVisitReturned: vi.fn(),
    setVisitDelivered: vi.fn(),
    setReopenStatus: vi.fn(),
    setScopeCompleted: vi.fn(),
    setSubmitError: vi.fn(),
    applyNextVisit: vi.fn(),
    openCloseVisit: false,
    scopeCompleted: false,
    majorClaimStamp: () => ({}),
  };
}

const post = () => vi.mocked(mobileApi.post);

describe('useVisitMilestones — Delivered and the pre-open guard', () => {
  beforeEach(() => { post().mockReset(); });

  it('a pre-open 409 sets the dedicated block, not the generic error, and does not mark delivered', async () => {
    post().mockRejectedValueOnce(new MobileApiError(BLOCK, 409, 'PREOPEN_REQUIRED'));
    const d = deps();
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(result.current.preOpen).toEqual({ block: BLOCK, warning: null });
    expect(d.setSubmitError).toHaveBeenCalledTimes(1);
    expect(d.setSubmitError).toHaveBeenCalledWith('');
    expect(d.setVisitDelivered).not.toHaveBeenCalled();
  });

  it('warn mode: the success path still runs and the notice comes from data.preOpenWarning', async () => {
    post().mockResolvedValueOnce({
      delivered: true, visitCompleted: false, visitCollected: false,
      preOpenWarning: { plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null },
    });
    post().mockResolvedValueOnce({}); // remarks save
    const d = deps();
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(d.setVisitDelivered).toHaveBeenCalledWith(true);
    expect(result.current.preOpen.block).toBeNull();
    expect(result.current.preOpen.warning).toBe(
      'SBA1234A has no pre-open check. Handed over without QC sign-off — the office has been told.',
    );
  });

  it('a retry clears an earlier block', async () => {
    post().mockRejectedValueOnce(new MobileApiError(BLOCK, 409, 'PREOPEN_REQUIRED'));
    const d = deps();
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(result.current.preOpen.block).toBe(BLOCK);
    post().mockResolvedValueOnce({ delivered: true, visitCompleted: false });
    post().mockResolvedValueOnce({});
    await act(async () => { await result.current.handleDelivered(); });
    expect(result.current.preOpen).toEqual({ block: null, warning: null });
    expect(d.setVisitDelivered).toHaveBeenCalledWith(true);
  });

  it('flag off / any other error: the generic error path is unchanged', async () => {
    post().mockRejectedValueOnce(new MobileApiError('Job not found', 404, 'NOT_FOUND'));
    const d = deps();
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(d.setSubmitError).toHaveBeenLastCalledWith('Job not found');
    expect(result.current.preOpen).toEqual({ block: null, warning: null });
  });

  it('flag off success (no preOpenWarning) shows no notice', async () => {
    post().mockResolvedValueOnce({ delivered: true, visitCompleted: false, visitCollected: false });
    post().mockResolvedValueOnce({});
    const d = deps();
    const { result } = renderHook(() => useVisitMilestones(d));
    await act(async () => { await result.current.handleDelivered(); });
    expect(d.setVisitDelivered).toHaveBeenCalledWith(true);
    expect(result.current.preOpen).toEqual({ block: null, warning: null });
  });
});
