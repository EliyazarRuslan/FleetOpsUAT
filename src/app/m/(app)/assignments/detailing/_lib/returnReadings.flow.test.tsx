// @vitest-environment jsdom
/**
 * The page's wiring of the reading checks, with the real hooks composed the
 * way page.tsx composes them: the visit's reading point (deriveJobFlags) feeds
 * the Start gate and the customer check; Return runs behind the customer check
 * and then the replacement's.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MobileWorkshopPair } from '@/lib/mobile/types';

const m = vi.hoisted(() => ({ customer: vi.fn(), replacement: vi.fn(), upload: vi.fn() }));
vi.mock('@/lib/offline/vehicleReading', () => ({
  submitCustomerReadingOrQueue: m.customer,
  submitReplacementReadingOrQueue: m.replacement,
}));
vi.mock('./uploadDetailingPhotos', () => ({ uploadReadingPhoto: m.upload }));
vi.mock('@/lib/mobile/client', () => ({
  getMobileToken: () => 'tok',
  MobileApiError: class MobileApiError extends Error {},
}));

import { deriveJobFlags, deriveMileageModes, deriveVisitFlags } from './detailingFormFlags';
import { useCustomerCheck } from './useCustomerCheck';
import { useReplacementChecks, type GuardedAction } from './useReplacementChecks';

function pair(over: Partial<MobileWorkshopPair>): MobileWorkshopPair {
  return {
    workshop: 'BORNEO (PANDAN)', scope: '1st Servicing', seq: 1, ccr: 'Effendy', completed: false, unsuccessful: false, mine: true,
    started: false, collected: false, returned: false, delivered: false, replacementKept: false, photos: [], ...over,
  };
}

const check = (odometer: number, id: string) => ({
  reading: { odometer, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, photoTakenAt: null, clientReadingId: id },
  photo: { file: new File([], 'd.jpg'), previewUrl: 'blob:', kind: 'image' as const },
});

/** The page's derivations and hooks for one job state. */
function usePageReadings(job: { pairs: MobileWorkshopPair[]; isReadyReturn: boolean; replacementVehicle: string }) {
  const visit = deriveVisitFlags(job.pairs, []);
  const flags = deriveJobFlags({
    form: { timeSlot: 'AM', detailNo: 'CRSVC00412', replacementVehicle: job.replacementVehicle },
    workshopPairs: job.pairs,
    currentVisitPair: visit.currentVisitPair,
    openRentalVisit: visit.openRentalVisit,
    isCompleted: false, scopeSubmitted: false, serverLocked: false, scopeCompleted: false,
    isReadyReturn: job.isReadyReturn,
    visitStarted: visit.currentVisitPair ? visit.currentVisitPair.started : null,
    visitReturned: visit.currentVisitPair ? visit.currentVisitPair.returned : null,
    attendedBy: 'Effendy', pickUpBy: null, meFullName: 'Effendy', reviewMode: false, isWeekLead: false, srtLeadPending: false,
    replacementDecision: job.replacementVehicle ? 'NEEDED' : 'NONE',
  });
  const modes = deriveMileageModes({
    notStarted: flags.notStarted, isRecoveryLane: flags.isRecoveryLane, fieldsLocked: flags.fieldsLocked, reviewMode: false,
    customerReading: flags.customerReading,
  });
  const rentalLegs = [visit.openRentalVisit, visit.closeRentalVisit, visit.openCloseVisit];
  const replacement = useReplacementChecks({
    assignmentId: 'job-1', replacementVehicle: job.replacementVehicle, replacementFuelType: 'PETROL',
    replacementDecision: job.replacementVehicle ? 'NEEDED' : 'NONE', isRecoveryLane: flags.isRecoveryLane, rentalLegs,
    isReadyReturn: job.isReadyReturn, replacementStaysOut: false, card: { replacementHandoverKm: 52010 },
  });
  const customer = useCustomerCheck({
    assignmentId: 'job-1', vehicleNumber: 'SPL757Y', fuelType: 'PETROL', service: { last: 79000, lastDate: null, next: null },
    jobKm: 80000, visitSeq: visit.currentVisitPair?.seq ?? null, readThisVisit: false, started: !flags.notStarted,
    isRecoveryLane: flags.isRecoveryLane, rentalLegs, onFiled: vi.fn(), point: flags.customerReading,
  });
  const guardAllReadings = (action: GuardedAction) => customer.guard(replacement.guard(action));
  return { flags, modes, customer, replacement, onCollected: customer.guardCollected, onReturn: guardAllReadings };
}

const collectedEarlier = pair({ seq: 1, started: true, collected: true, completed: true });

beforeEach(() => {
  vi.clearAllMocks();
  m.customer.mockResolvedValue('sent');
  m.replacement.mockResolvedValue('sent');
  m.upload.mockResolvedValue({ urls: [], queued: 0, rejected: [] });
});

describe('reading checks across a job', () => {
  it('the return visit: Collected asks nothing, Return asks for the customer vehicle and then the replacement', async () => {
    const back = pair({ seq: 2, scope: 'Returning of Vehicle', collected: true });
    const job = { pairs: [collectedEarlier, back], isReadyReturn: true, replacementVehicle: 'SMD6240J' };
    const { result } = renderHook(() => usePageReadings(job));
    expect(result.current.flags.customerReading).toBe('return');
    expect(result.current.modes.mileageRequired).toBe(false);

    const collected = vi.fn();
    act(() => result.current.onCollected(collected)());
    expect(collected).toHaveBeenCalledTimes(1);
    expect(result.current.customer.sheet.isOpen).toBe(false);

    const handleReturn = vi.fn();
    act(() => result.current.onReturn(handleReturn)());
    expect(result.current.customer.sheet).toMatchObject({ isOpen: true, eyebrow: 'Return · Customer vehicle', vehicleNumber: 'SPL757Y' });
    expect(result.current.replacement.sheet.isOpen).toBe(false);

    await act(async () => result.current.customer.sheet.onSubmit(check(80650, 'rd_cust')));
    await waitFor(() => expect(result.current.replacement.sheet.isOpen).toBe(true));
    expect(m.customer).toHaveBeenCalledWith('job-1', 'RETURN', expect.objectContaining({ odometer: 80650 }), 2);
    expect(result.current.replacement.sheet).toMatchObject({ eyebrow: 'Replacement · Return', vehicleNumber: 'SMD6240J' });
    expect(handleReturn).not.toHaveBeenCalled();

    await act(async () => result.current.replacement.sheet.onSubmit(check(52400, 'rd_repl')));
    await waitFor(() => expect(handleReturn).toHaveBeenCalledTimes(1));
    expect(m.replacement).toHaveBeenCalledWith('job-1', 'RETURN', expect.objectContaining({ odometer: 52400 }));
    expect(handleReturn).toHaveBeenCalledWith({ replacementStaysOut: false });
  });

  it('the return visit with no replacement: Return asks for the customer vehicle only', async () => {
    const back = pair({ seq: 2, scope: 'Returning of Vehicle', collected: true });
    const { result } = renderHook(() => usePageReadings({ pairs: [collectedEarlier, back], isReadyReturn: true, replacementVehicle: '' }));
    const handleReturn = vi.fn();
    act(() => result.current.onReturn(handleReturn)());
    expect(result.current.customer.sheet.isOpen).toBe(true);
    await act(async () => result.current.customer.sheet.onSubmit(check(80650, 'rd_cust')));
    await waitFor(() => expect(handleReturn).toHaveBeenCalledTimes(1));
    expect(m.replacement).not.toHaveBeenCalled();
  });

  it('a movement in between: Start is a tap with no reading, and no press asks for the customer vehicle', () => {
    const toHq = pair({ seq: 2, workshop: 'HQ', scope: 'Bring back to HQ' });
    const { result } = renderHook(() => usePageReadings({ pairs: [collectedEarlier, toHq], isReadyReturn: false, replacementVehicle: '' }));
    expect(result.current.flags).toMatchObject({ customerReading: 'none', notStarted: true, suppressAutoStart: true, manualStart: true });
    expect(result.current.modes.mileageRequired).toBe(false);

    const started = { pairs: [collectedEarlier, { ...toHq, started: true }], isReadyReturn: false, replacementVehicle: '' };
    const working = renderHook(() => usePageReadings(started)).result;
    const collected = vi.fn();
    const completed = vi.fn();
    act(() => working.current.onCollected(collected)());
    act(() => working.current.onReturn(completed)());
    expect(collected).toHaveBeenCalledTimes(1);
    expect(completed).toHaveBeenCalledTimes(1);
    expect(working.current.customer.sheet.isOpen).toBe(false);
    expect(m.customer).not.toHaveBeenCalled();
  });

  it('the collecting visit is unchanged: Start needs the reading, and Collected asks when Start did not read the customer vehicle', () => {
    const first = pair({ seq: 1 });
    const { result } = renderHook(() => usePageReadings({ pairs: [first], isReadyReturn: false, replacementVehicle: '' }));
    expect(result.current.flags).toMatchObject({ customerReading: 'collection', suppressAutoStart: false, manualStart: false });
    expect(result.current.modes.mileageRequired).toBe(true);

    const working = renderHook(() => usePageReadings({ pairs: [{ ...first, started: true }], isReadyReturn: false, replacementVehicle: '' })).result;
    const collected = vi.fn();
    act(() => working.current.onCollected(collected)());
    expect(collected).not.toHaveBeenCalled();
    expect(working.current.customer.sheet).toMatchObject({ isOpen: true, eyebrow: 'Collected · Customer vehicle' });
  });
});
