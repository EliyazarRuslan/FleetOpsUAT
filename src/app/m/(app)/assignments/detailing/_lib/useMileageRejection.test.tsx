// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import { MobileApiError } from '@/lib/mobile/client';

const m = vi.hoisted(() => ({ items: [] as QueuedItem[] }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: m.items }) }));

import { useMileageRejection } from './useMileageRejection';

const ATTENTION = { code: 'MILEAGE_BELOW_SERVICE' as const, currentKm: 1200, floorKm: 45000 };
const NOTICE = 'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.';

function flagged(over: Partial<QueuedItem> = {}): QueuedItem {
  return {
    id: 'crid-1',
    url: '/api/mobile/detailing-reports',
    method: 'POST',
    body: { remarks: 'left at gate', actionTaken: 'jump start', currentMileage: 1200 },
    kind: 'detailing-report',
    createdAt: 10,
    failed: true,
    lastStatus: 400,
    needsAttention: ATTENTION,
    ...over,
  };
}

function setup(ready = true) {
  const onRestore = vi.fn();
  const flagField = vi.fn();
  const hook = renderHook((p: { ready: boolean }) => useMileageRejection({ clientReportId: 'crid-1', ready: p.ready, onRestore, flagField }), {
    initialProps: { ready },
  });
  return { ...hook, onRestore, flagField };
}

beforeEach(() => {
  m.items = [];
});

describe('useMileageRejection — a queued replay refused for mileage', () => {
  it('shows the persistent notice and restores the queued values once the form is ready', () => {
    m.items = [flagged()];
    const { result, onRestore, flagField, rerender } = setup(false);
    expect(result.current.notice).toBe(NOTICE);
    expect(onRestore).not.toHaveBeenCalled(); // not before the card prefill lands

    rerender({ ready: true });
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onRestore.mock.calls[0][0]).toMatchObject({ remarks: 'left at gate', actionTaken: 'jump start' });
    expect(flagField).toHaveBeenCalledWith(ATTENTION);
  });

  it('restores only once — later renders never overwrite what the CCR is correcting', () => {
    m.items = [flagged()];
    const { onRestore, rerender } = setup();
    rerender({ ready: true });
    rerender({ ready: true });
    expect(onRestore).toHaveBeenCalledOnce();
  });

  it('the notice goes once the corrected resubmit replaces or drains the flagged copy', () => {
    m.items = [flagged()];
    const { result, rerender } = setup();
    expect(result.current.notice).toBe(NOTICE);
    m.items = [flagged({ failed: undefined, needsAttention: undefined, createdAt: 20 })]; // re-queued, corrected
    rerender({ ready: true });
    expect(result.current.notice).toBeNull();
    m.items = [];
    rerender({ ready: true });
    expect(result.current.notice).toBeNull();
  });

  it('does nothing for another form or a plain failure', () => {
    m.items = [flagged({ id: 'crid-2' }), flagged({ id: 'crid-1:save', needsAttention: undefined })];
    const { result, onRestore } = setup();
    expect(result.current.notice).toBeNull();
    expect(onRestore).not.toHaveBeenCalled();
  });
});

describe('useMileageRejection — the online path', () => {
  it('flags the field inline for a live 400 MILEAGE_BELOW_SERVICE', () => {
    const { result, flagField } = setup();
    const err = new MobileApiError('below', 400, 'MILEAGE_BELOW_SERVICE', undefined, { success: false, code: 'MILEAGE_BELOW_SERVICE', floorKm: 45000, currentMileage: 1200 });
    let handled = false;
    act(() => { handled = result.current.flagLive(err); });
    expect(handled).toBe(true);
    expect(flagField).toHaveBeenCalledWith(ATTENTION);
    expect(result.current.notice).toBeNull(); // inline on the field; the banner is for queued work
  });

  it('leaves every other error to the caller', () => {
    const { result, flagField } = setup();
    expect(result.current.flagLive(new MobileApiError('bad', 400, 'OTHER', undefined, { code: 'OTHER' }))).toBe(false);
    expect(result.current.flagLive(new Error('x'))).toBe(false);
    expect(flagField).not.toHaveBeenCalled();
  });
});
