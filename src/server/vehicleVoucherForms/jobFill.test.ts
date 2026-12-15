import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';

const q = vi.hoisted(() => ({ job: vi.fn(), customers: vi.fn(), fleet: vi.fn() }));
vi.mock('@/server/vehicleCondition/prefillQueries', () => ({
  loadPrefillJob: q.job, loadAgreementCustomers: q.customers, loadFleetInfo: q.fleet,
}));

import { fillFromJobFacts, withJobFacts } from './jobFill';

const rental = getVoucherTemplate('rental-st-passenger');
const exchange = getVoucherTemplate('exchange-passenger');
const FACTS = { agreementNo: 'N', hirerName: 'Acme Pte Ltd', vehicleModel: 'Toyota Altis' };

describe('fillFromJobFacts', () => {
  it('fills the blank hirer and make / model of a rental', () => {
    expect(fillFromJobFacts(rental, { 'details.vehicleRegNo': 'SNB4821K' }, FACTS)).toEqual({
      'details.vehicleRegNo': 'SNB4821K',
      'details.agreementNo': 'N',
      'details.hirer': 'Acme Pte Ltd',
      'details.makeModel': 'Toyota Altis',
    });
  });

  it('never replaces what the job card already filled', () => {
    const out = fillFromJobFacts(rental, { 'details.hirer': 'Tan Ah Kow' }, FACTS);
    expect(out['details.hirer']).toBe('Tan Ah Kow');
    expect(out['details.makeModel']).toBe('Toyota Altis');
  });

  it('unknown facts leave the field blank', () => {
    expect(fillFromJobFacts(rental, {}, { agreementNo: null, hirerName: null, vehicleModel: null })).toEqual({});
  });

  it('an exchange: the customer model only on the customer’s car', () => {
    const out = fillFromJobFacts(exchange, {}, FACTS);
    const modelKeys = Object.keys(out).filter((k) => out[k] === 'Toyota Altis');
    expect(modelKeys.length).toBeGreaterThan(0);
    expect(modelKeys.every((k) => k.startsWith('cust-'))).toBe(true);
  });
});

describe('withJobFacts — a voucher about another car than the job’s (C1)', () => {
  const closeLeg = getVoucherTemplate('rental-st-close-passenger');
  const POOL = {} as never;
  beforeEach(() => {
    vi.clearAllMocks();
    // The job delivers SNB1111A; the Close takes SNB2222B back.
    q.job.mockResolvedValue({ agreementNo: 'N', vehicleNumber: 'SNB1111A', vehicleModel: 'Toyota Hiace', replacementVehicle: null, replacementVehicleModel: null, userEmail: null });
    q.customers.mockImplementation(async (_p: unknown, plates: string[]) => new Map(plates.map((p) => [p, `Hirer of ${p}`])));
    q.fleet.mockImplementation(async (_p: unknown, plates: string[]) => new Map(plates.map((p) => [p, { vehicleType: 'SEDAN', model: `Model of ${p}` }])));
  });

  it.each([
    [exchange.id, 'details.agreementNo'],
    [rental.id, 'details.agreementNo'],
    [closeLeg.id, 'details.agreementNo'],
    ['service-breakdown', 'vehicle.agreementNo'],
  ] as const)('only fills a blank %s agreement on the job car', async (id, key) => {
    const template = getVoucherTemplate(id);
    expect((await withJobFacts(POOL, template, 'j', {}, 'SNB2222B'))[key]).toBeUndefined();
    expect((await withJobFacts(POOL, template, 'j', {}, 'SNB1111A'))[key]).toBe('N');
    expect((await withJobFacts(POOL, template, 'j', { [key]: 'CCR' }))[key]).toBe('CCR');
  });

  it('fills from the voucher’s own car, never the job car’s make / model', async () => {
    const out = await withJobFacts(POOL, closeLeg, 'job-1', { 'details.vehicleRegNo': 'SNB2222B' }, 'snb-2222b');
    expect(out['details.makeModel']).toBe('Model of SNB2222B');
    expect(out['details.hirer']).toBe('Hirer of SNB2222B');
    expect(q.customers).toHaveBeenCalledWith(POOL, ['SNB2222B']);
  });

  it('the job’s own car (same plate, any spacing) fills from the job as before', async () => {
    const out = await withJobFacts(POOL, closeLeg, 'job-1', {}, ' snb 1111a ');
    expect(out['details.makeModel']).toBe('Toyota Hiace');
    expect(out['details.hirer']).toBe('Hirer of SNB1111A');
  });

  it('no voucher plate given → the job’s car, as before', async () => {
    const out = await withJobFacts(POOL, closeLeg, 'job-1', {});
    expect(out['details.makeModel']).toBe('Toyota Hiace');
  });
});
