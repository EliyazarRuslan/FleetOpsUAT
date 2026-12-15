// @vitest-environment jsdom
/**
 * The page's Back-To-Back wiring with the real hooks: the Return press holds
 * behind the replacement RETURN check; the check offers Back-To-Back; choosing
 * it hides the check (held action kept); Back brings it back; a confirm drops
 * the held Return — /return (the held action) never runs.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';

vi.mock('@/lib/offline/vehicleReading', () => ({ submitReplacementReadingOrQueue: vi.fn() }));
vi.mock('./uploadDetailingPhotos', () => ({ uploadReadingPhoto: vi.fn() }));
vi.mock('@/lib/mobile/client', () => ({ getMobileToken: () => 'tok', MobileApiError: class extends Error {} }));

import { useBackToBack } from './useBackToBack';
import { useReplacementChecks } from './useReplacementChecks';

const CARD = {
  id: 'job-R', vehicleNumber: 'SNB1234A', timeSlot: '09:00-11:00', status: 'READY_RETURN', replacementVehicle: 'SKA5678B',
  replacementDecision: 'NEEDED', isOpenRental: false, jobScope: 'Servicing', backToBackEnabled: true, hasOpenBackToBack: false,
  workshopPairs: [
    { workshop: 'Borneo', scope: 'Servicing', seq: 1, ccr: 'Ali', completed: true, unsuccessful: false, mine: true, started: true, collected: true, returned: false, delivered: false, replacementKept: false, photos: [] },
    { workshop: 'Borneo', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ali', completed: false, unsuccessful: false, mine: true, started: true, collected: true, returned: false, delivered: false, replacementKept: false, photos: [] },
  ],
} as unknown as DetailingCard;

const MARKED = { odometer: 53000, energy: 'FUEL' as const, fuelEighths: 5, batteryPct: null };

function usePage(opts: { isReadyReturn: boolean; marked?: typeof MARKED; online?: boolean; card?: DetailingCard; handoverKm?: number | null; bJob?: boolean }) {
  const b2b = useBackToBack({ card: opts.card ?? CARD, vehicleOutcome: null, online: opts.online ?? true });
  const replacement = useReplacementChecks({
    assignmentId: 'job-R', replacementVehicle: 'SKA5678B', replacementFuelType: 'PETROL', replacementDecision: 'NEEDED',
    rentalLegs: [false, false, false], isReadyReturn: opts.isReadyReturn, replacementStaysOut: false,
    card: { replacementHandoverKm: opts.handoverKm === undefined ? 52010 : opts.handoverKm }, backToBack: b2b.choice, sheetHidden: b2b.isOpen,
    handedOutElsewhere: opts.bJob === true, marked: opts.marked,
  });
  return { b2b, replacement };
}

beforeEach(() => vi.clearAllMocks());

describe('Back-To-Back on the replacement RETURN check', () => {
  it('confirm drops the held Return — it never runs', () => {
    const { result } = renderHook(() => usePage({ isReadyReturn: true, marked: MARKED }));
    const handleReturn = vi.fn();
    act(() => result.current.replacement.guard(handleReturn)());
    expect(result.current.replacement.sheet).toMatchObject({ isOpen: true, prefill: MARKED });
    expect(result.current.replacement.sheet.backToBack).toMatchObject({ disabledReason: null });

    act(() => result.current.replacement.sheet.backToBack?.onChoose());
    expect(result.current.b2b.isOpen).toBe(true);
    expect(result.current.replacement.sheet.isOpen).toBe(false);

    act(() => {
      result.current.replacement.abandonHeld();
      result.current.b2b.confirmed({ id: 4, bJobId: 'job-B', plate: 'SGB2222B' });
    });
    expect(result.current.replacement.sheet.isOpen).toBe(false);
    expect(result.current.b2b.isOpen).toBe(false);
    expect(handleReturn).not.toHaveBeenCalled();
  });

  it('Back from the Back-To-Back sheet returns to the check with its other choices', () => {
    const { result } = renderHook(() => usePage({ isReadyReturn: true, marked: MARKED }));
    const handleReturn = vi.fn();
    act(() => result.current.replacement.guard(handleReturn)());
    act(() => result.current.replacement.sheet.backToBack?.onChoose());
    act(() => result.current.b2b.close());
    expect(result.current.replacement.sheet).toMatchObject({ isOpen: true, prefill: MARKED });
    // "Replacement stays with customer" still works and runs the held Return as before.
    act(() => result.current.replacement.sheet.onSkipReturn?.());
    expect(handleReturn).toHaveBeenCalledWith({ replacementStaysOut: true });
  });

  it('offline: the choice is there but disabled with the signal copy', () => {
    const { result } = renderHook(() => usePage({ isReadyReturn: true, online: false }));
    act(() => result.current.replacement.guard(vi.fn())());
    expect(result.current.replacement.sheet.backToBack?.disabledReason).toBe('Back-To-Back needs signal');
  });

  it('the HANDOVER check and a refused scope never offer it', () => {
    const handover = renderHook(() => usePage({ isReadyReturn: false, handoverKm: null })).result;
    act(() => handover.current.replacement.guard(vi.fn())());
    expect(handover.current.replacement.sheet.isOpen).toBe(true);
    expect(handover.current.replacement.sheet.backToBack).toBeUndefined();

    const refused = renderHook(() => usePage({ isReadyReturn: true, card: { ...CARD, backToBackEnabled: false } })).result;
    act(() => refused.current.replacement.guard(vi.fn())());
    expect(refused.current.replacement.sheet.backToBack).toBeUndefined();
  });
});

describe('B job: A went out on the parent job', () => {
  it('a fresh B job: Completed Job / Submit / Delivered run with no Handover sheet, and no arrival prompt', () => {
    const { result } = renderHook(() => usePage({ isReadyReturn: false, handoverKm: null, bJob: true }));
    expect(result.current.replacement.arrival.due).toBe(false);
    const completed = vi.fn();
    const delivered = vi.fn();
    act(() => result.current.replacement.guard(completed)());
    act(() => result.current.replacement.guardDelivery(delivered)());
    expect(completed).toHaveBeenCalledWith({ replacementStaysOut: false });
    expect(delivered).toHaveBeenCalledTimes(1);
    expect(result.current.replacement.sheet.isOpen).toBe(false);
    act(() => result.current.replacement.arrival.open());
    expect(result.current.replacement.sheet.isOpen).toBe(false);
  });

  it("the B job's return visit still checks A's RETURN", () => {
    const { result } = renderHook(() => usePage({ isReadyReturn: true, handoverKm: null, bJob: true }));
    const handleReturn = vi.fn();
    act(() => result.current.replacement.guard(handleReturn)());
    expect(result.current.replacement.sheet).toMatchObject({ isOpen: true, eyebrow: 'Replacement · Return', vehicleNumber: 'SKA5678B' });
    expect(handleReturn).not.toHaveBeenCalled();
  });

  it('a normal job still asks for the Handover', () => {
    const { result } = renderHook(() => usePage({ isReadyReturn: false, handoverKm: null }));
    expect(result.current.replacement.arrival.due).toBe(true);
    act(() => result.current.replacement.guard(vi.fn())());
    expect(result.current.replacement.sheet).toMatchObject({ isOpen: true, eyebrow: 'Replacement · Handover' });
  });
});
