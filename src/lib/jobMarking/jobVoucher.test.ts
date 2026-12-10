import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import {
  closedStageLine,
  currentStageKey,
  exchangeStageKey,
  formKindOf,
  jobFormKind,
  jobHasReplacement,
  jobStages,
  jobVoucherType,
  jobVoucherTypeForKind,
  stageOpen,
  stageVoucherLeg,
  visitRentalLegs,
  voucherTypesOf,
  type JobFacts,
} from './jobVoucher';

const job = (over: Partial<JobFacts> = {}): JobFacts => ({
  isOpenRental: false,
  vehicleType: null,
  replacementVehicle: null,
  replacementDecision: null,
  status: null,
  visit: null,
  ...over,
});

describe('jobFormKind', () => {
  it('is rental for an open rental, else exchange', () => {
    expect(jobFormKind(job({ isOpenRental: true }))).toBe('rental');
    expect(jobFormKind(job())).toBe('exchange');
  });

  it('is the service breakdown form for a recovery fixed on site or outsourced', () => {
    expect(jobFormKind(job({ isRecovery: true, vehicleOutcome: 'RETURNED' }))).toBe('breakdown');
    expect(jobFormKind(job({ isRecovery: true, vehicleOutcome: 'OUTSOURCED' }))).toBe('breakdown');
    expect(jobFormKind(job({ isRecovery: true, vehicleOutcome: 'WORKSHOP' }))).toBe('exchange');
    // No outcome picked yet: today's exchange form.
    expect(jobFormKind(job({ isRecovery: true, vehicleOutcome: null }))).toBe('exchange');
    expect(jobFormKind(job({ isRecovery: false, vehicleOutcome: 'RETURNED' }))).toBe('exchange');
    expect(jobFormKind(job({ isOpenRental: true, isRecovery: true, vehicleOutcome: 'RETURNED' }))).toBe('rental');
  });
});

describe('jobVoucherTypeForKind', () => {
  it('is the one class-less service breakdown template', () => {
    expect(jobVoucherTypeForKind('breakdown')).toBe('service-breakdown');
  });
});

describe('the breakdown kind has no marking stages', () => {
  it('lists none', () => {
    expect(jobStages('breakdown', job({ isRecovery: true, vehicleOutcome: 'RETURNED' }))).toEqual([]);
  });
});

describe('formKindOf', () => {
  it('maps registry categories', () => {
    expect(formKindOf('exchange-passenger')).toBe('exchange');
    expect(formKindOf('rental-lt-commercial')).toBe('rental');
    expect(formKindOf('service-breakdown')).toBe('breakdown');
  });
  it('is null for pre-open and unknown ids', () => {
    expect(formKindOf('pre-open-check')).toBeNull();
    expect(formKindOf('nonsense')).toBeNull();
  });
});

describe('voucherTypesOf', () => {
  it("lists each kind's template ids from the registry, and never the pre-open check", () => {
    expect(voucherTypesOf('exchange')).toEqual(['exchange-passenger', 'exchange-commercial']);
    expect(voucherTypesOf('rental')).toEqual(
      ['rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger', 'rental-lt-commercial', 'rental-st-open-passenger', 'rental-st-open-commercial', 'rental-st-close-passenger', 'rental-st-close-commercial', 'rental-lt-open-passenger', 'rental-lt-open-commercial', 'rental-lt-close-passenger', 'rental-lt-close-commercial'],
    );
    expect(voucherTypesOf('breakdown')).toEqual(['service-breakdown']);
    expect([...voucherTypesOf('exchange'), ...voucherTypesOf('rental')]).not.toContain('pre-open-check');
  });
});

describe('jobHasReplacement', () => {
  it('needs a non-blank vehicle and a decision other than NONE', () => {
    expect(jobHasReplacement(job({ replacementVehicle: 'SGX1234A' }))).toBe(true);
    expect(jobHasReplacement(job({ replacementVehicle: 'SGX1234A', replacementDecision: 'YES' }))).toBe(true);
    expect(jobHasReplacement(job({ replacementVehicle: '  ' }))).toBe(false);
    expect(jobHasReplacement(job({ replacementVehicle: null }))).toBe(false);
    expect(jobHasReplacement(job({ replacementVehicle: 'SGX1234A', replacementDecision: 'NONE' }))).toBe(false);
  });
});

describe('jobVoucherType', () => {
  it('uses the vehicle class when it is known', () => {
    expect(jobVoucherType('exchange', job({ vehicleType: 'Sedan' }))).toBe('exchange-passenger');
    expect(jobVoucherType('rental-lt', job({ vehicleType: 'Van' }), undefined, 'open')).toBe('rental-lt-open-commercial');
    expect(jobVoucherType('rental-lt', job({ vehicleType: 'Sedan' }), undefined, 'close')).toBe('rental-lt-close-passenger');
  });
  it('is null when the class cannot be told', () => {
    expect(jobVoucherType('rental-st', job({ vehicleType: null }), undefined, 'open')).toBeNull();
  });
  it('lets the asked class win', () => {
    expect(jobVoucherType('rental-st', job({ vehicleType: 'Sedan' }), 'COMMERCIAL', 'open')).toBe('rental-st-open-commercial');
    expect(jobVoucherType('rental-st', job(), 'PASSENGER', 'open')).toBe('rental-st-open-passenger');
  });
});

describe('visitRentalLegs', () => {
  const visit = (rentalLeg: 'open' | 'close' | null, openClose?: boolean) => ({
    collected: false, delivered: false, returned: false, rentalLeg, openClose,
  });
  it('maps the visit to the vouchers it touches', () => {
    expect(visitRentalLegs(job({ visit: visit('open', true) }))).toEqual(['open', 'close']);
    expect(visitRentalLegs(job({ visit: visit('open') }))).toEqual(['open']);
    expect(visitRentalLegs(job({ visit: visit('close') }))).toEqual(['close']);
    expect(visitRentalLegs(job({ visit: visit(null) }))).toEqual([]);
    expect(visitRentalLegs(job())).toEqual([]);
  });
});

describe('stageVoucherLeg', () => {
  it('maps rental section keys to legs', () => {
    expect(stageVoucherLeg('open')).toBe('open');
    expect(stageVoucherLeg('close')).toBe('close');
    expect(stageVoucherLeg('cust-in')).toBeNull();
  });
});

describe('jobStages', () => {
  it('lists all four exchange stages with a replacement', () => {
    const stages = jobStages('exchange', job({ replacementVehicle: 'SGX1234A' }));
    expect(stages).toEqual([
      { sectionKey: 'cust-in', label: 'Customer car · In', moment: 'collection' },
      { sectionKey: 'repl-out', label: 'Replacement · Out', moment: 'collection' },
      { sectionKey: 'cust-out', label: 'Customer car · Out', moment: 'return' },
      { sectionKey: 'repl-in', label: 'Replacement · In', moment: 'return' },
    ]);
  });
  it('drops the replacement stages without one', () => {
    expect(jobStages('exchange', job()).map((s) => s.sectionKey)).toEqual(['cust-in', 'cust-out']);
  });
  it('lists open and close for a rental', () => {
    expect(jobStages('rental', job({ isOpenRental: true }))).toEqual([
      { sectionKey: 'open', label: 'Open rental', moment: 'collection' },
      { sectionKey: 'close', label: 'Close rental', moment: 'return' },
    ]);
  });
  it('uses section keys that exist in the registry templates', () => {
    const exchange = getVoucherTemplate('exchange-passenger').sections.map((s) => s.key);
    const rental = getVoucherTemplate('rental-st-passenger').sections.map((s) => s.key);
    const withRepl = job({ replacementVehicle: 'SGX1234A' });
    for (const s of jobStages('exchange', withRepl)) expect(exchange).toContain(s.sectionKey);
    for (const s of jobStages('rental', job())) expect(rental).toContain(s.sectionKey);
  });
});

describe('currentStageKey', () => {
  const withRepl = job({ replacementVehicle: 'SGX1234A' });
  const stages = jobStages('exchange', withRepl);

  it('is null for an empty list', () => {
    expect(currentStageKey([], job())).toBeNull();
  });
  it('is the first collection stage before return', () => {
    const visit = { collected: false, delivered: false, returned: false, rentalLeg: null };
    expect(currentStageKey(stages, job({ visit }))).toBe('cust-in');
  });
  it('is the first return stage once returned', () => {
    const visit = { collected: true, delivered: true, returned: true, rentalLeg: null };
    expect(currentStageKey(stages, job({ visit }))).toBe('cust-out');
  });
  it('is the return stage when the job is READY_RETURN', () => {
    expect(currentStageKey(stages, job({ status: 'READY_RETURN' }))).toBe('cust-out');
  });
  it('treats a missing visit as collection otherwise', () => {
    expect(currentStageKey(stages, job({ visit: null }))).toBe('cust-in');
  });

  describe('a rental job', () => {
    const rental = (rentalLeg: 'open' | 'close' | null) =>
      job({ isOpenRental: true, visit: { collected: false, delivered: false, returned: false, rentalLeg } });
    const rentalStages = jobStages('rental', rental(null));

    it('a Close Rental visit is on the close stage from its start', () => {
      expect(currentStageKey(rentalStages, rental('close'))).toBe('close');
    });
    it('an Open Rental visit (and one with no rental leg) is on the open stage', () => {
      expect(currentStageKey(rentalStages, rental('open'))).toBe('open');
      expect(currentStageKey(rentalStages, rental(null))).toBe('open');
    });
    it('the close leg only counts on a rental job', () => {
      const visit = { collected: false, delivered: false, returned: false, rentalLeg: 'close' as const };
      expect(currentStageKey(stages, job({ replacementVehicle: 'SGX1234A', visit }))).toBe('cust-in');
    });
  });
});

describe('exchangeStageKey', () => {
  it('names the stage that records a vehicle at a moment', () => {
    expect(exchangeStageKey('customer', 'collection')).toBe('cust-in');
    expect(exchangeStageKey('replacement', 'collection')).toBe('repl-out');
    expect(exchangeStageKey('customer', 'return')).toBe('cust-out');
    expect(exchangeStageKey('replacement', 'return')).toBe('repl-in');
  });
});

describe('stageOpen / closedStageLine', () => {
  const facts = (over: Partial<JobFacts> = {}): JobFacts =>
    ({ isOpenRental: false, replacementVehicle: null, replacementDecision: null, status: null, visit: null, ...over });
  const collection = { sectionKey: 'cust-in', label: 'Customer car · In', moment: 'collection' } as const;
  const ret = { sectionKey: 'cust-out', label: 'Customer car · Out', moment: 'return' } as const;

  it('a collection stage is always open; a return one only when the facts say so (absent = open, as the server reads it)', () => {
    expect(stageOpen(collection, facts({ returnStagesOpen: false }))).toBe(true);
    expect(stageOpen(ret, facts({ returnStagesOpen: false }))).toBe(false);
    expect(stageOpen(ret, facts({ returnStagesOpen: true }))).toBe(true);
    expect(stageOpen(ret, facts())).toBe(true);
  });

  it('says what opens it', () => {
    expect(closedStageLine(facts())).toBe('Opens after RTR');
    expect(closedStageLine(facts({ isOpenRental: true }))).toBe('Opens at Close Rental');
  });
});

describe('a return-only job (every visit is Returning of Vehicle)', () => {
  const back = (over: Partial<JobFacts> = {}) =>
    job({ returnOnly: true, replacementVehicle: 'SPC4839R', ...over });

  it('marks only the return stages: customer car out + replacement in', () => {
    expect(jobStages('exchange', back()).map((s) => s.sectionKey)).toEqual(['cust-out', 'repl-in']);
  });

  it('with no replacement: the customer car out only', () => {
    expect(jobStages('exchange', back({ replacementVehicle: null })).map((s) => s.sectionKey)).toEqual(['cust-out']);
  });

  it('is at the return moment from the start', () => {
    expect(currentStageKey(jobStages('exchange', back()), back())).toBe('cust-out');
  });

  it('a rental job keeps both of its stages', () => {
    expect(jobStages('rental', back({ isOpenRental: true })).map((s) => s.sectionKey)).toEqual(['open', 'close']);
  });

  it('any other job keeps its collection stages', () => {
    expect(jobStages('exchange', job({ replacementVehicle: 'SPC4839R' })).map((s) => s.sectionKey)).toEqual([
      'cust-in', 'repl-out', 'cust-out', 'repl-in',
    ]);
  });
});
