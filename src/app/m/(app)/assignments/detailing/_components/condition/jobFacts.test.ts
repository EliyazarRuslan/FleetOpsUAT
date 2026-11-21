import { describe, expect, it } from 'vitest';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { jobFactsOf } from './jobFacts';

const pair = (over: Partial<MobileWorkshopPair>): MobileWorkshopPair =>
  ({
    workshop: 'W', scope: 'S', seq: 1, ccr: null, completed: false, unsuccessful: false, mine: true,
    started: true, collected: false, returned: false, delivered: false, replacementKept: false, photos: [],
    ...over,
  }) as MobileWorkshopPair;

const card = (over: Partial<DetailingCard>): DetailingCard =>
  ({ id: '7', vehicleNumber: 'SNB1234A', replacementVehicle: null, ...over }) as DetailingCard;

describe('jobFactsOf', () => {
  it('reads the rules’ fields off the card, with absent ones as null / false', () => {
    expect(jobFactsOf(card({}))).toEqual({
      isOpenRental: false,
      vehicleType: null,
      replacementVehicle: null,
      replacementDecision: null,
      status: null,
      visit: null,
    });
  });

  it('carries the job’s rental flag, vehicle type, replacement and status', () => {
    const facts = jobFactsOf(card({
      isOpenRental: true, vehicleType: 'Sedan', replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED', status: 'READY_RETURN',
    }));
    expect(facts).toMatchObject({
      isOpenRental: true, vehicleType: 'Sedan', replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED', status: 'READY_RETURN',
    });
  });

  it('takes the caller’s first open visit, skipping others’ and finished ones', () => {
    const facts = jobFactsOf(card({
      workshopPairs: [
        pair({ mine: false, returned: true }),
        pair({ completed: true, returned: true }),
        pair({ unsuccessful: true, returned: true }),
        pair({ collected: true, delivered: true }),
      ],
    }));
    expect(facts.visit).toEqual({ collected: true, delivered: true, returned: false, rentalLeg: null });
  });

  it('carries the current visit’s rental leg, as the job form tells them apart', () => {
    const leg = (scope: string, workshop = '') => jobFactsOf(card({ isOpenRental: true, workshopPairs: [pair({ scope, workshop })] })).visit?.rentalLeg;
    expect(leg('Close Rental')).toBe('close');
    expect(leg('CLOSE RENTAL - collect from customer')).toBe('close');
    // Legacy rows carry the text in the workshop field.
    expect(leg('', 'Close Rental')).toBe('close');
    expect(leg('Open Rental')).toBe('open');
    // One trip that delivers and collects is treated as the form treats it: an open-rental visit.
    expect(leg('Open-Close Rental')).toBe('open');
    expect(leg('Servicing')).toBeNull();
  });

  it('a finished Close Rental visit no longer sets the leg — the next open visit does', () => {
    const facts = jobFactsOf(card({
      isOpenRental: true,
      workshopPairs: [pair({ scope: 'Close Rental', completed: true }), pair({ scope: 'Open Rental', seq: 2 })],
    }));
    expect(facts.visit?.rentalLeg).toBe('open');
  });

  it('has no visit when none of the pairs is the caller’s open one', () => {
    expect(jobFactsOf(card({ workshopPairs: [pair({ mine: false })] })).visit).toBeNull();
  });
});
