import { describe, expect, it } from 'vitest';
import type { LimousineJobContact } from '@/lib/limousineJobContacts';
import { emptyNewJobAccount } from './newJob';
import {
  accountDraftOf, accountPartsOf, contactDetailsChanged, contactFilled, contactTypeOfField, detailsFromContact, newJobAccountOf,
  searchValuesOf, typedContact, type AccountMatch, type NewJobAccountInitial,
} from './newJobAccountDraft';

const account: AccountMatch = {
  id: 'acc-1', account_code: 'ACME', prefix: 'Mr', first_name: 'Ann', last_name: 'Lee', company_name: 'Acme Pte Ltd', account_email: 'ann@acme.test',
  persons_in_charge: [{ prefix: 'Ms', first_name: 'Bea', last_name: 'Tan', email: 'bea@acme.test', phone: '9000' }],
};

const initial: NewJobAccountInitial = {
  account,
  fields: {
    bookedBy: { name: 'Bob', phone: '1', email: 'b@x.test' }, passenger: { name: 'Pat', phone: '2', email: 'p@x.test' }, poClientRef: 'PO9',
    assignmentType: 'FARM_OUT', driver: '', car: '', startMileage: '', endMileage: '', subconName: 'Sub One', vehicleType: 'Van',
  },
};

describe('accountDraftOf', () => {
  it('is the blank draft when there is no saved job', () => {
    expect(accountDraftOf()).toEqual(emptyNewJobAccount());
  });

  it('reports a saved job as the panel starts from it (subcon by name, not yet linked)', () => {
    expect(accountDraftOf(initial)).toEqual({
      account: { id: 'acc-1', name: expect.any(String) },
      bookedBy: initial.fields.bookedBy, passenger: initial.fields.passenger, poClientRef: 'PO9',
      assignmentType: 'FARM_OUT', driver: '', car: '', startMileage: '', endMileage: '',
      subcon: { id: '', name: 'Sub One' }, vehicleType: 'Van',
    });
  });
});

describe('accountPartsOf / newJobAccountOf', () => {
  it('puts the vehicle type on the side of the assignment type', () => {
    const inHouse = accountPartsOf({ ...initial, fields: { ...initial.fields, assignmentType: 'IN_HOUSE' } });
    expect(inHouse.assignmentDetails).toMatchObject({ model: 'Van', carType: '' });
    expect(accountPartsOf(initial).assignmentDetails).toMatchObject({ model: '', carType: 'Van' });
    expect(newJobAccountOf({ ...inHouse, assignmentType: 'FARM_OUT' }).vehicleType).toBe('');
  });
});

describe('searchValuesOf', () => {
  it('shows the account code, first contact and company', () => {
    expect(searchValuesOf(account)).toEqual({ account: 'ACME', billing: 'Ms Bea Tan', company: 'Acme Pte Ltd' });
    expect(searchValuesOf(null)).toEqual({ account: '', billing: '', company: '' });
  });
});

describe('contact helpers', () => {
  const details = accountPartsOf(initial).jobDetails;
  const saved: LimousineJobContact = { id: 'c1', contactType: 'BOOKED_BY', fullName: 'Bob', phone: '1', email: 'b@x.test' } as LimousineJobContact;

  it('maps fields to their contact type', () => {
    expect(contactTypeOfField('bookedByPhone')).toBe('BOOKED_BY');
    expect(contactTypeOfField('passengerName')).toBe('PASSENGER');
    expect(contactTypeOfField('poClientRef')).toBeNull();
  });

  it('trims and compares the typed contact', () => {
    expect(typedContact({ ...details, bookedByName: '  Bob   Ray ' }, 'BOOKED_BY')).toEqual({ fullName: 'Bob Ray', phone: '1', email: 'b@x.test' });
    expect(contactDetailsChanged(details, 'BOOKED_BY', saved)).toBe(false);
    expect(contactDetailsChanged({ ...details, bookedByPhone: '3' }, 'BOOKED_BY', saved)).toBe(true);
  });

  it('knows whether a contact is filled', () => {
    expect(contactFilled(details, 'PASSENGER')).toEqual({ complete: true, any: true });
    expect(contactFilled({ ...details, passengerName: '', passengerPhone: '', passengerEmail: ' ' }, 'PASSENGER')).toEqual({ complete: false, any: false });
  });

  it('fills the fields from a saved contact', () => {
    expect(detailsFromContact('PASSENGER', { ...saved, phone: null, email: null } as unknown as LimousineJobContact)).toEqual({ passengerName: 'Bob', passengerPhone: '', passengerEmail: '' });
  });
});
