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
      returnStagesOpen: false,
      isRecovery: false,
      vehicleOutcome: null,
      returnOnly: false,
    });
  });

  it('return-only: every visit is Returning of Vehicle (SNR995T) — not a rental, not a job that collected first', () => {
    const only = (c: Partial<DetailingCard>) => jobFactsOf(card(c)).returnOnly;
    expect(only({ jobScope: 'Returning of Vehicle', workshopPairs: [pair({ scope: 'Returning of Vehicle', seq: 2 })] })).toBe(true);
    expect(only({ jobScope: 'Returning of Vehicle' })).toBe(true);
    expect(only({ workshopPairs: [pair({ scope: 'Servicing', completed: true, mine: false }), pair({ scope: 'Returning of Vehicle', seq: 2 })] })).toBe(false);
    expect(only({ isOpenRental: true, jobScope: 'Returning of Vehicle', workshopPairs: [pair({ scope: 'Returning of Vehicle' })] })).toBe(false);
  });

  it('carries the recovery flag and the SRT’s outcome pick (Service Breakdown Form switch)', () => {
    const recovery = card({ detailNo: 'CRSR0000072' });
    expect(jobFactsOf(recovery, 'RETURNED')).toMatchObject({ isRecovery: true, vehicleOutcome: 'RETURNED' });
    expect(jobFactsOf(card({ timeSlot: 'BREAKDOWN' }), null)).toMatchObject({ isRecovery: true, vehicleOutcome: null });
    expect(jobFactsOf(card({ detailNo: 'CRSVC00421' }), 'OUTSOURCED')).toMatchObject({ isRecovery: false });
  });

  it('return stages open: a rental job once it has a Close Rental (or Open-Close) visit; any other job once marked RTR', () => {
    const open = (c: DetailingCard) => jobFactsOf(c).returnStagesOpen;
    expect(open(card({ isOpenRental: true, workshopPairs: [pair({ scope: 'Open Rental' })] }))).toBe(false);
    expect(open(card({ isOpenRental: true, workshopPairs: [pair({ scope: 'Open Rental', mine: false }), pair({ scope: 'Close Rental', seq: 2 })] }))).toBe(true);
    expect(open(card({ isOpenRental: true, workshopPairs: [pair({ scope: 'Open-Close Rental' })] }))).toBe(true);
    expect(open(card({ workshopPairs: [pair({ scope: 'Servicing' })] }))).toBe(false);
    expect(open(card({ status: 'READY_RETURN', workshopPairs: [pair({ scope: 'Servicing' })] }))).toBe(true);
    expect(open(card({ status: 'IN_PROGRESS', workshopPairs: [pair({ scope: 'Servicing', completed: true, mine: false }), pair({ scope: 'Returning of Vehicle', seq: 2 })] }))).toBe(true);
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
    expect(facts.visit).toEqual({ collected: true, delivered: true, returned: false, rentalLeg: null, openClose: false });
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

  it('flags an Open-Close trip on the visit (both rental stages belong to it)', () => {
    const openClose = (scope: string) => jobFactsOf(card({ isOpenRental: true, workshopPairs: [pair({ scope })] })).visit?.openClose;
    expect(openClose('Open-Close Rental')).toBe(true);
    expect(openClose('Open Rental')).toBe(false);
    expect(openClose('Close Rental')).toBe(false);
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

  describe('a rental job is told by its scope, whatever slot the office planned it in', () => {
    const rental = (over: Partial<DetailingCard>) => jobFactsOf(card(over)).isOpenRental;

    it('the caller’s current visit decides: an Open or Close Rental leg is a rental job', () => {
      // As planned on PROD: scope "Open Rental" in the 13:30 slot, no job type — the card's flag is false.
      expect(rental({ isOpenRental: false, jobScope: 'Open Rental', workshopPairs: [pair({ workshop: '', scope: 'Open Rental' })] })).toBe(true);
      expect(rental({ workshopPairs: [pair({ scope: 'Close Rental, Sales - Charmaine' })] })).toBe(true);
      expect(rental({ workshopPairs: [pair({ scope: 'Open rental (With RFID)' })] })).toBe(true);
      expect(rental({ workshopPairs: [pair({ scope: 'Open & Close Rental - Collect back' })] })).toBe(true);
      expect(rental({ workshopPairs: [pair({ scope: '1st Servicing' })] })).toBe(false);
    });

    it('a recovery job (BREAKDOWN lane or CRSR ref) is always on the exchange form', () => {
      expect(rental({ timeSlot: 'BREAKDOWN', isOpenRental: true, workshopPairs: [pair({ scope: 'Open Rental' })] })).toBe(false);
      expect(rental({ detailNo: 'CRSR0000071', jobScope: 'Close Rental' })).toBe(false);
    });

    it('a job mixing a service visit and a rental one follows the visit the caller is on', () => {
      const mixed = [pair({ scope: 'Check tyre condition', seq: 1 }), pair({ scope: 'Open Rental', seq: 2, mine: false })];
      expect(rental({ workshopPairs: mixed })).toBe(false);
      const onRentalLeg = [pair({ scope: 'Check tyre condition', seq: 1, completed: true }), pair({ scope: 'Open Rental', seq: 2 })];
      expect(rental({ workshopPairs: onRentalLeg })).toBe(true);
    });

    it('with no visit of the caller’s open: any visit that was not a failed trip, else the job’s own scope', () => {
      expect(rental({ workshopPairs: [pair({ scope: 'Open Rental', completed: true })] })).toBe(true);
      expect(rental({ workshopPairs: [pair({ scope: 'Close Rental', mine: false })] })).toBe(true);
      expect(rental({ workshopPairs: [pair({ scope: 'Open Rental', unsuccessful: true }), pair({ scope: 'Servicing', completed: true })] })).toBe(false);
      // A legacy job has no visits at all.
      expect(rental({ jobScope: 'Close rental', workshopPairs: [] })).toBe(true);
      expect(rental({ jobScope: 'Returning of Vehicle' })).toBe(false);
    });

    it('the card’s own rental flag still counts on its own', () => {
      expect(rental({ isOpenRental: true, workshopPairs: [pair({ scope: 'Deliver vehicle' })] })).toBe(true);
    });
  });
});
