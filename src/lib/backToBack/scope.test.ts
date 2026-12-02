import { describe, expect, it } from 'vitest';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import {
  BACK_TO_BACK_REFUSALS,
  BACK_TO_BACK_REFUSAL_MESSAGES,
  backToBackScope,
  type BackToBackRefusal,
} from './scope';

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair =>
  ({
    workshop: 'Borneo Motors', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ali', completed: false,
    unsuccessful: false, mine: true, started: true, collected: true, returned: false, delivered: false,
    replacementKept: false, photos: [],
    ...over,
  }) as MobileWorkshopPair;

const earlier = pair({ scope: 'Servicing', seq: 1, completed: true, collected: true, returned: false });

/** An eligible card: detailing job, Ready To Return, my open RTR visit collected, replacement out. */
const card = (over: Partial<DetailingCard> = {}): DetailingCard =>
  ({
    id: 'job-1', vehicleNumber: 'SNB1234A', detailNo: 'CRSVC00042', timeSlot: '09:00-11:00',
    status: 'READY_RETURN', replacementVehicle: 'SKA5678B', replacementDecision: 'NEEDED',
    replacementReturnDone: false, replacementKeptThisVisit: false, isOpenRental: false,
    company: 'Acme Pte Ltd', jobScope: 'Servicing',
    workshopPairs: [earlier, pair()],
    ...over,
  }) as DetailingCard;

const base = { hasOpenBackToBack: false };
const refusal = (c: DetailingCard, opts: Parameters<typeof backToBackScope>[1] = base) =>
  backToBackScope(c, opts).reason;

describe('backToBackScope', () => {
  it('allows the Returning of Vehicle visit of a Ready To Return job with a replacement out', () => {
    expect(backToBackScope(card(), base)).toEqual({ allowed: true, reason: null });
  });

  it('allows a recovery job that meets the rest (exchange form, no breakdown outcome)', () => {
    expect(backToBackScope(card({ detailNo: 'CRSR0000072' }), base)).toEqual({ allowed: true, reason: null });
    expect(backToBackScope(card({ timeSlot: 'BREAKDOWN' }), { ...base, vehicleOutcome: 'WORKSHOP' }))
      .toEqual({ allowed: true, reason: null });
  });

  it('matches the return scope trimmed and case-insensitively', () => {
    expect(refusal(card({ workshopPairs: [earlier, pair({ scope: '  returning of vehicle ' })] }))).toBeNull();
  });

  it('a replacement is a plate with any decision but NONE (jobHasReplacement): a legacy null decision counts', () => {
    expect(refusal(card({ replacementDecision: null }))).toBeNull();
    expect(refusal(card({ replacementDecision: '' }))).toBeNull();
    expect(refusal(card({ replacementVehicle: ' SKA5678B ' }))).toBeNull();
  });

  it('never on a rental job', () => {
    expect(refusal(card({ isOpenRental: true }))).toBe('RENTAL_JOB');
  });

  it('never on a recovery job marked on the Service Breakdown Form', () => {
    const recovery = card({ detailNo: 'CRSR0000072' });
    expect(refusal(recovery, { ...base, vehicleOutcome: 'RETURNED' })).toBe('BREAKDOWN_FORM_JOB');
    expect(refusal(recovery, { ...base, vehicleOutcome: 'OUTSOURCED' })).toBe('BREAKDOWN_FORM_JOB');
  });

  it.each([null, 'WORKSHOP', 'COMPLETED', 'READY'])('refuses status %s', (status) => {
    expect(refusal(card({ status }))).toBe('NOT_READY_RETURN');
  });

  it('refuses when the caller has no open visit', () => {
    expect(refusal(card({ workshopPairs: [earlier, pair({ mine: false })] }))).toBe('NO_OPEN_VISIT');
    expect(refusal(card({ workshopPairs: [earlier, pair({ completed: true })] }))).toBe('NO_OPEN_VISIT');
    expect(refusal(card({ workshopPairs: [earlier, pair({ unsuccessful: true })] }))).toBe('NO_OPEN_VISIT');
    expect(refusal(card({ workshopPairs: undefined }))).toBe('NO_OPEN_VISIT');
  });

  it('refuses when the caller’s open visit is not the Returning of Vehicle visit', () => {
    const c = card({ workshopPairs: [pair({ scope: 'Servicing', seq: 1, completed: false }), pair()] });
    expect(refusal(c)).toBe('NOT_RETURN_VISIT');
  });

  it('refuses before the customer vehicle is collected on this visit', () => {
    expect(refusal(card({ workshopPairs: [earlier, pair({ collected: false })] }))).toBe('NOT_COLLECTED');
  });

  it('refuses once the customer vehicle is returned on this visit', () => {
    expect(refusal(card({ workshopPairs: [earlier, pair({ returned: true })] }))).toBe('ALREADY_RETURNED');
  });

  it.each([
    ['no plate', { replacementVehicle: null }],
    ['blank plate', { replacementVehicle: '  ' }],
    ['decision NONE', { replacementDecision: 'NONE' }],
    ['decision NONE with no plate', { replacementDecision: 'NONE', replacementVehicle: null }],
  ])('refuses a job with no replacement (%s)', (_label, over) => {
    expect(refusal(card(over as Partial<DetailingCard>))).toBe('NO_REPLACEMENT');
  });

  it('refuses when the replacement was declared kept on this visit', () => {
    expect(refusal(card({ workshopPairs: [earlier, pair({ replacementKept: true })] }))).toBe('REPLACEMENT_KEPT');
    expect(refusal(card({ replacementKeptThisVisit: true }))).toBe('REPLACEMENT_KEPT');
  });

  it('refuses when the replacement RETURN reading is already filed', () => {
    expect(refusal(card({ replacementReturnDone: true }))).toBe('REPLACEMENT_ALREADY_RETURNED');
  });

  it('refuses while the job has an open Back-To-Back', () => {
    expect(refusal(card(), { hasOpenBackToBack: true })).toBe('OPEN_BACK_TO_BACK');
  });

  it('returns allowed false with the refusal code', () => {
    expect(backToBackScope(card({ status: 'WORKSHOP' }), base)).toEqual({ allowed: false, reason: 'NOT_READY_RETURN' });
  });
});

describe('BACK_TO_BACK_REFUSAL_MESSAGES', () => {
  it('has a plain message for every refusal code', () => {
    for (const code of BACK_TO_BACK_REFUSALS) {
      const message = BACK_TO_BACK_REFUSAL_MESSAGES[code as BackToBackRefusal];
      expect(message.trim()).not.toBe('');
      for (const sentence of message.split(/(?<=\.)\s+/)) {
        expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(20);
      }
    }
    expect(Object.keys(BACK_TO_BACK_REFUSAL_MESSAGES).sort()).toEqual([...BACK_TO_BACK_REFUSALS].sort());
  });
});
