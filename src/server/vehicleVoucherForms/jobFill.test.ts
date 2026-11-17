import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { fillFromJobFacts } from './jobFill';

const rental = getVoucherTemplate('rental-st-passenger');
const exchange = getVoucherTemplate('exchange-passenger');
const FACTS = { hirerName: 'Acme Pte Ltd', vehicleModel: 'Toyota Altis' };

describe('fillFromJobFacts', () => {
  it('fills the blank hirer and make / model of a rental', () => {
    expect(fillFromJobFacts(rental, { 'details.vehicleRegNo': 'SNB4821K' }, FACTS)).toEqual({
      'details.vehicleRegNo': 'SNB4821K',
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
    expect(fillFromJobFacts(rental, {}, { hirerName: null, vehicleModel: null })).toEqual({});
  });

  it('an exchange: the customer model only on the customer’s car', () => {
    const out = fillFromJobFacts(exchange, {}, FACTS);
    const modelKeys = Object.keys(out).filter((k) => out[k] === 'Toyota Altis');
    expect(modelKeys.length).toBeGreaterThan(0);
    expect(modelKeys.every((k) => k.startsWith('cust-'))).toBe(true);
  });
});
