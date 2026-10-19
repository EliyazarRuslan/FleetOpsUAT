import { describe, expect, it } from 'vitest';
import {
  QUOTATION_STATUSES,
  canVendor,
  isQuotationStatus,
  vendorStatusLabel,
  type VendorAction,
} from './quotationState';

const S = ['AWAITING_VENDOR', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const;

const TABLE: Record<VendorAction, readonly string[]> = {
  SAVE_DRAFT: ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN'],
  SUBMIT: ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN'],
  AMEND: ['PENDING'],
  WITHDRAW: ['PENDING'],
  READY_RETURN: ['APPROVED'],
  ADD_SUPPLEMENTARY: ['APPROVED'],
};

describe('canVendor', () => {
  for (const action of Object.keys(TABLE) as VendorAction[]) {
    for (const status of S) {
      it(`${action} on ${status} -> ${TABLE[action].includes(status)}`, () => {
        expect(canVendor(action, status)).toBe(TABLE[action].includes(status));
      });
    }
  }
  it('rejects unknown statuses', () => {
    expect(canVendor('SUBMIT', 'BOGUS')).toBe(false);
    expect(canVendor('AMEND', '')).toBe(false);
  });
});

describe('statuses', () => {
  it('lists every status', () => {
    expect([...QUOTATION_STATUSES]).toEqual([...S]);
  });
  it('guards', () => {
    expect(isQuotationStatus('PENDING')).toBe(true);
    expect(isQuotationStatus('nope')).toBe(false);
  });
});

describe('vendorStatusLabel', () => {
  it('labels', () => {
    expect(vendorStatusLabel('AWAITING_VENDOR', null)).toBe('Quote needed');
    expect(vendorStatusLabel('PENDING', null)).toBe('Waiting for approval');
    expect(vendorStatusLabel('APPROVED', null)).toBe('Approved');
    expect(vendorStatusLabel('APPROVED', '2026-10-01T00:00:00.000Z')).toBe('Authorised — proceed');
    expect(vendorStatusLabel('REJECTED', null)).toBe('Rejected — please revise');
    expect(vendorStatusLabel('WITHDRAWN', null)).toBe('Withdrawn');
    expect(vendorStatusLabel('WEIRD', null)).toBe('WEIRD');
  });
});
