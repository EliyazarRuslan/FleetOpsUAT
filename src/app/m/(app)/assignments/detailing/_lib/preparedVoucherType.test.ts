import { describe, expect, it } from 'vitest';
import type { JobFacts } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import { preparedVoucherType } from './preparedVoucherType';

const card = (visitStarted: boolean | null) => ({ id: 'j1', visitStarted }) as unknown as DetailingCard;
const facts = (over: Partial<JobFacts> = {}): JobFacts => ({
  isOpenRental: false,
  vehicleType: 'SEDAN',
  replacementVehicle: null,
  replacementDecision: null,
  status: null,
  visit: null,
  ...over,
});

describe('preparedVoucherType', () => {
  it('names the exchange form once the visit is started and the vehicle tells its class', () => {
    expect(preparedVoucherType(card(true), facts())).toBe('exchange-passenger');
    expect(preparedVoucherType(card(true), facts({ vehicleType: 'VAN' }))).toBe('exchange-commercial');
  });

  it('waits while the visit is not started — opening a job never uses a voucher number', () => {
    expect(preparedVoucherType(card(false), facts())).toBeNull();
    expect(preparedVoucherType(card(null), facts())).toBeNull();
  });

  it('waits for the first tap on a rental job (Short- or Long-term is asked)', () => {
    expect(preparedVoucherType(card(true), facts({ isOpenRental: true }))).toBeNull();
  });

  it('waits for the first tap when the vehicle type cannot tell Passenger or Commercial', () => {
    expect(preparedVoucherType(card(true), facts({ vehicleType: null }))).toBeNull();
  });
});

describe('preparedVoucherType — Service Breakdown Form', () => {
  it('names the service breakdown form for a started recovery fixed on site or outsourced', () => {
    expect(preparedVoucherType(card(true), facts({ isRecovery: true, vehicleOutcome: 'RETURNED' }))).toBe('service-breakdown');
    expect(preparedVoucherType(card(true), facts({ isRecovery: true, vehicleOutcome: 'OUTSOURCED', vehicleType: null }))).toBe('service-breakdown');
  });

  it('keeps the exchange form while no outcome is picked, and waits before Start', () => {
    expect(preparedVoucherType(card(true), facts({ isRecovery: true, vehicleOutcome: null }))).toBe('exchange-passenger');
    expect(preparedVoucherType(card(false), facts({ isRecovery: true, vehicleOutcome: 'RETURNED' }))).toBeNull();
  });
});
