import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { returnStageKeys, type JobFacts } from '@/lib/jobMarking/jobVoucher';
import { NO_RETURN_LOCK, returnStageLock } from './returnStageLock';

const exchange = getVoucherTemplate('exchange-passenger');
const rental = getVoucherTemplate('rental-st-passenger');
const NONE: ReadonlySet<string> = new Set();

const facts = (over: Partial<JobFacts> = {}): JobFacts => ({
  isOpenRental: false,
  replacementVehicle: 'SKA1234A',
  replacementDecision: null,
  status: 'IN_PROGRESS',
  visit: null,
  returnStagesOpen: false,
  ...over,
});

describe('returnStageKeys', () => {
  it('exchange returns the customer car out and the replacement in; rental the close', () => {
    expect([...returnStageKeys('exchange')]).toEqual(['cust-out', 'repl-in']);
    expect([...returnStageKeys('rental')]).toEqual(['close']);
  });
});

describe('returnStageLock', () => {
  it('closes the exchange return sections until RTR', () => {
    const lock = returnStageLock(exchange, facts(), NONE);
    expect([...lock.closed].sort()).toEqual(['cust-out', 'repl-in']);
    expect(lock.line).toBe('Opens after RTR');
  });

  it('closes the rental close section until a Close Rental visit', () => {
    const lock = returnStageLock(rental, facts({ isOpenRental: true }), NONE);
    expect([...lock.closed]).toEqual(['close']);
    expect(lock.line).toBe('Opens at Close Rental');
  });

  it('opens everything once the job is at its return moment', () => {
    expect(returnStageLock(exchange, facts({ returnStagesOpen: true }), NONE)).toBe(NO_RETURN_LOCK);
    expect(returnStageLock(exchange, facts({ returnStagesOpen: undefined }), NONE)).toBe(NO_RETURN_LOCK);
  });

  it('locks nothing without a job, a template, or on the other kind of form', () => {
    expect(returnStageLock(exchange, null, NONE)).toBe(NO_RETURN_LOCK);
    expect(returnStageLock(null, facts(), NONE)).toBe(NO_RETURN_LOCK);
    expect(returnStageLock(rental, facts(), NONE)).toBe(NO_RETURN_LOCK);
  });

  it('leaves a signed return section alone', () => {
    const lock = returnStageLock(exchange, facts(), new Set(['cust-out']));
    expect([...lock.closed]).toEqual(['repl-in']);
  });
});
