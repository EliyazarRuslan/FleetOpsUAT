import { describe, expect, it } from 'vitest';
import { chauffeurFormFacts, chauffeurJobPayload, emptyChauffeurForm, endTimeError, endTimeHint } from './chauffeurJobForm';
import type { CustomerAccount } from '../_components/CustomerAccountField';

const account = { id: 'a1', prefix: '', first_name: '', last_name: '', company_name: 'Acme', account_email: '' } satisfies CustomerAccount;
const filled = { ...emptyChauffeurForm, account, jobDate: '2026-12-02', startTime: '0900', endTime: '1700' };

describe('chauffeurFormFacts', () => {
  it('is ready with an account, date and two different valid times', () => {
    const facts = chauffeurFormFacts(filled);
    expect(facts).toMatchObject({ start: '09:00', end: '17:00', sameTime: false, ready: true, farmOut: false });
    expect(facts.costFacts?.accountId).toBe('a1');
  });
  it('is not ready (and not priced) when the times match', () => {
    const facts = chauffeurFormFacts({ ...filled, endTime: '0900' });
    expect(facts).toMatchObject({ sameTime: true, ready: false, costFacts: null });
    expect(endTimeError({ ...filled, endTime: '0900' }, facts)).toBe('End time must differ from the start');
  });
  it('flags a bad 4-digit end time and hints the next-day rule', () => {
    const form = { ...filled, endTime: '2500' };
    const facts = chauffeurFormFacts(form);
    expect(endTimeError(form, facts)).toBe('Use 0000–2359');
    expect(endTimeHint(form, facts)).toBe('Earlier than the start = the next day');
  });
});

describe('chauffeurJobPayload', () => {
  it('sends the driver for In-House and the subcon for Farm-Out', () => {
    const inHouse = chauffeurJobPayload({ ...filled, driverName: 'Ali', subcon: { id: 's1', name: 'Top' } }, '09:00', '17:00');
    expect(inHouse).toMatchObject({ accountId: 'a1', jobType: 'IN_HOUSE', driverName: 'Ali', subconId: '' });
    const farmOut = chauffeurJobPayload({ ...filled, jobType: 'OUTSOURCE', driverName: 'Ali', subcon: { id: 's1', name: 'Top' } }, '09:00', '17:00');
    expect(farmOut).toMatchObject({ jobType: 'OUTSOURCE', driverName: '', subconId: 's1' });
  });
});
