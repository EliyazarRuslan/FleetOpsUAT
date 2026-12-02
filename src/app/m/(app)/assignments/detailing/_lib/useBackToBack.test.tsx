// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { BACK_TO_BACK_NEEDS_SIGNAL } from '@/lib/backToBack/copy';

const m = vi.hoisted(() => ({ load: vi.fn(), mark: vi.fn() }));
vi.mock('./loadDetailingCard', () => ({ loadDetailingCard: m.load, markJobCardsChanged: m.mark }));

import type { Dispatch, SetStateAction } from 'react';
import { applyBackToBackConfirmed, backToBackChoice, backToBackOffered, useBackToBack } from './useBackToBack';
import type { ReplacementCardFields } from './useReplacementChecks';

/** A state box with a React-style setter (value or updater). */
function holder<T>(initial: T): [{ value: T }, Dispatch<SetStateAction<T>>] {
  const box = { value: initial };
  return [box, (v) => { box.value = typeof v === 'function' ? (v as (p: T) => T)(box.value) : v; }];
}

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair => ({
  workshop: 'Borneo Motors', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ali', completed: false, unsuccessful: false, mine: true,
  started: true, collected: true, returned: false, delivered: false, replacementKept: false, photos: [], ...over,
});
const earlier = pair({ scope: 'Servicing', seq: 1, completed: true });

const card = (over: Partial<DetailingCard> = {}): DetailingCard => ({
  id: 'job-R', vehicleNumber: 'SNB1234A', detailNo: 'CRSVC00042', timeSlot: '09:00-11:00', status: 'READY_RETURN',
  replacementVehicle: 'SKA5678B', replacementDecision: 'NEEDED', replacementReturnDone: false, replacementKeptThisVisit: false,
  isOpenRental: false, company: 'Acme Pte Ltd', jobScope: 'Servicing', workshopPairs: [earlier, pair()],
  backToBackEnabled: true, hasOpenBackToBack: false, ...over,
}) as DetailingCard;

beforeEach(() => vi.clearAllMocks());

describe('backToBackOffered (sheet choice visibility)', () => {
  it('allowed: table set up and the scope rule allows', () => {
    expect(backToBackOffered(card(), null)).toBe(true);
  });

  it('table missing (or an older cached card) → hidden', () => {
    expect(backToBackOffered(card({ backToBackEnabled: false }), null)).toBe(false);
    expect(backToBackOffered(card({ backToBackEnabled: undefined }), null)).toBe(false);
    expect(backToBackOffered(null, null)).toBe(false);
  });

  it('refused by scope → hidden (not a return visit, open Back-To-Back, no replacement, breakdown outcome)', () => {
    expect(backToBackOffered(card({ workshopPairs: [pair({ scope: 'Servicing', seq: 1 })] }), null)).toBe(false);
    expect(backToBackOffered(card({ hasOpenBackToBack: true }), null)).toBe(false);
    expect(backToBackOffered(card({ replacementDecision: 'NONE' }), null)).toBe(false);
    expect(backToBackOffered(card({ timeSlot: 'BREAKDOWN' }), 'RETURNED')).toBe(false);
  });
});

describe('backToBackChoice', () => {
  it('offline → shown disabled with "Back-To-Back needs signal"', () => {
    const onChoose = vi.fn();
    expect(backToBackChoice(true, false, onChoose)).toEqual({ disabledReason: BACK_TO_BACK_NEEDS_SIGNAL, onChoose });
    expect(backToBackChoice(true, true, onChoose)).toEqual({ disabledReason: null, onChoose });
    expect(backToBackChoice(false, true, onChoose)).toBeNull();
  });
});

describe('useBackToBack', () => {
  it('opens on choose, closes on Back, and stops offering once confirmed', () => {
    const { result } = renderHook(() => useBackToBack({ card: card(), vehicleOutcome: null, online: true }));
    act(() => result.current.choice?.onChoose());
    expect(result.current.isOpen).toBe(true);
    act(() => result.current.close());
    expect(result.current.isOpen).toBe(false);
    act(() => result.current.choice?.onChoose());
    act(() => result.current.confirmed({ id: 4, bJobId: 'job-B', plate: 'SGB2222B' }));
    expect(result.current).toMatchObject({ isOpen: false, done: { bJobId: 'job-B', plate: 'SGB2222B' }, choice: null });
  });
});

describe('applyBackToBackConfirmed (success path)', () => {
  it('drops the held Return (no /return), mirrors the stamp, and reads the card again', async () => {
    const fresh = card({ backToBackBJobId: 'job-B' });
    m.load.mockResolvedValue({ card: fresh, source: 'active' });
    const [returned, setVisitReturned] = holder<boolean | null>(null);
    const [pairs, setWorkshopPairs] = holder<MobileWorkshopPair[]>([earlier, pair()]);
    const [replacement, setReplacementCard] = holder<ReplacementCardFields>({});
    const [jobCard, setJobCard] = holder<DetailingCard | null>(card());
    const deps = {
      abandonHeld: vi.fn(), confirmed: vi.fn(), setVisitReturned, setWorkshopPairs, setReplacementCard, setJobCard,
      queryClient: {} as never, assignmentId: 'job-R',
    };
    const result = { id: 4, bJobId: 'job-B', plate: 'SGB2222B' };
    applyBackToBackConfirmed(result, deps);

    expect(deps.abandonHeld).toHaveBeenCalledTimes(1);
    expect(deps.confirmed).toHaveBeenCalledWith(result);
    expect(returned.value).toBe(true);
    expect(pairs.value[1]).toMatchObject({ returned: true, replacementKept: true });
    expect(pairs.value[0]).toBe(earlier);
    expect(replacement.value).toEqual({ replacementKeptThisVisit: true });
    expect(jobCard.value).toMatchObject({ backToBackBJobId: 'job-B', backToBackRole: 'source', hasOpenBackToBack: true });
    expect(m.mark).toHaveBeenCalledWith(deps.queryClient, 'job-R');
    expect(m.load).toHaveBeenCalledWith(deps.queryClient, 'job-R');
    await vi.waitFor(() => expect(jobCard.value).toBe(fresh));
  });

  it('a failed re-read is logged; the mirrored state stays', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.load.mockRejectedValue(new Error('offline'));
    const [jobCard, setJobCard] = holder<DetailingCard | null>(card());
    applyBackToBackConfirmed({ id: 4, bJobId: 'job-B', plate: 'SGB2222B' }, {
      abandonHeld: vi.fn(), confirmed: vi.fn(), setVisitReturned: vi.fn(), setWorkshopPairs: vi.fn(), setReplacementCard: vi.fn(),
      setJobCard, queryClient: {} as never, assignmentId: 'job-R',
    });
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    expect(jobCard.value).toMatchObject({ backToBackBJobId: 'job-B' });
    err.mockRestore();
  });
});
