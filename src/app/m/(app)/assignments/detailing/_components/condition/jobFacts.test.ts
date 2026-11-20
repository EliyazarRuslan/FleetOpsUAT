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
    expect(facts.visit).toEqual({ collected: true, delivered: true, returned: false });
  });

  it('has no visit when none of the pairs is the caller’s open one', () => {
    expect(jobFactsOf(card({ workshopPairs: [pair({ mine: false })] })).visit).toBeNull();
  });
});
