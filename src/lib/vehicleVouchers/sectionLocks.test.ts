import { describe, it, expect } from 'vitest';
import { getVoucherTemplate } from './registry';
import type { VoucherTemplate } from './types';
import {
  completedSignatureSections, lockedSectionChanges, lockedSectionsFor, mergeLockedValues, sectionKeyOfField, sectionOfSlot, stripLockedKeys,
} from './sectionLocks';

const rental = getVoucherTemplate('rental-st-commercial');
const exchange = getVoucherTemplate('exchange-commercial');
const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/a.png', signedAt: '' });

/** No registered template has an optional slot; this one has a required and an optional one in `open`. */
const withOptional: VoucherTemplate = {
  ...getVoucherTemplate('rental-st-passenger'),
  sections: [
    { key: 'open', title: 'Open', fields: [], signatures: [
      { key: 'open-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true },
      { key: 'open-ccr', label: 'CCR', signer: 'STAFF', required: false },
    ] },
  ],
};

describe('sectionLocks', () => {
  it('section of a field key / slot', () => {
    expect(sectionKeyOfField('open.tyres.detail')).toBe('open');
    expect(sectionKeyOfField('cust-in.remarks')).toBe('cust-in');
    expect(sectionOfSlot(rental, 'close-hirer')).toBe('close');
    expect(sectionOfSlot(rental, 'ghost')).toBeNull();
  });

  it('a leg completes on its required slots only; unknown slots and slot-less sections never complete', () => {
    expect(completedSignatureSections(rental, [sig('ghost')])).toEqual([]);
    expect(completedSignatureSections(withOptional, [sig('open-ccr')])).toEqual([]);
    expect(completedSignatureSections(withOptional, [sig('open-hirer')])).toEqual(['open']);
    expect(completedSignatureSections(rental, [sig('open-hirer')])).toEqual(['open']);
    expect(completedSignatureSections(rental, [sig('open-hirer'), sig('close-hirer')])).toEqual(['open', 'close']);
    expect(completedSignatureSections(exchange, [sig('repl-out-customer')])).toEqual(['repl-out']);
  });

  it('changes: changed locked keys only; blank-equivalents and unlocked keys are not changes', () => {
    const stored = { 'open.a': 1, 'open.b': null, 'close.a': 2 };
    const locks = { open: 't' };
    expect(lockedSectionChanges(stored, { 'open.a': 1, 'open.b': '', 'close.a': 3 }, locks)).toEqual([]);
    expect(lockedSectionChanges(stored, { 'open.a': 2 }, locks)).toEqual(['open']);
    expect(lockedSectionChanges(stored, { 'open.c.detail': 'new' }, locks)).toEqual(['open']);
  });

  it('merge keeps stored locked values; strip removes locked keys', () => {
    const locks = { open: 't' };
    expect(mergeLockedValues({ 'open.a': 1, 'close.a': 2 }, { 'close.a': 3, 'close.b': 4 }, locks)).toEqual({ 'close.a': 3, 'close.b': 4, 'open.a': 1 });
    expect(stripLockedKeys({ 'open.a': 1, 'close.a': 2 }, locks)).toEqual({ 'close.a': 2 });
  });
});

describe('lockedSectionsFor', () => {
  it('details locks with the first signed stage', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(lockedSectionsFor(t, [])).toEqual([]);
    expect(lockedSectionsFor(t, [sig('open-hirer')]).sort()).toEqual(['details', 'open']);
  });

  it('an optional slot alone locks nothing, not even the details', () => {
    expect(lockedSectionsFor(getVoucherTemplate('rental-st-passenger'), [sig('ghost')])).toEqual([]);
    expect(lockedSectionsFor(withOptional, [sig('open-ccr')])).toEqual([]);
  });

  it('exchange stages lock independently, in any order', () => {
    const t = getVoucherTemplate('exchange-passenger');
    expect(lockedSectionsFor(t, [sig('repl-out-customer')]).sort()).toEqual(['details', 'repl-out']);
    expect(lockedSectionsFor(t, [sig('repl-out-customer'), sig('cust-in-customer')]).sort()).toEqual(['cust-in', 'details', 'repl-out']);
  });
});

describe('Service Breakdown Form locks', () => {
  const t = getVoucherTemplate('service-breakdown');

  it('needs both Done by and Acknowledged by before anything locks', () => {
    expect(completedSignatureSections(t, [sig('breakdown-staff')])).toEqual([]);
    expect(lockedSectionsFor(t, [sig('breakdown-staff')])).toEqual([]);
    expect(completedSignatureSections(t, [sig('breakdown-staff'), sig('breakdown-customer')])).toEqual(['signoff']);
    expect(lockedSectionsFor(t, [sig('breakdown-staff'), sig('breakdown-customer')]).sort())
      .toEqual(['breakdown', 'response', 'signoff', 'vehicle']);
  });
});
