import { describe, it, expect } from 'vitest';
import { getVoucherTemplate } from './registry';
import {
  completedSignatureSections, lockedSectionChanges, mergeLockedValues, sectionKeyOfField, sectionOfSlot, stripLockedKeys,
} from './sectionLocks';

const rental = getVoucherTemplate('ccr-st-rental-commercial');
const swop = getVoucherTemplate('swop-commercial');
const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/a.png', signedAt: '' });

describe('sectionLocks', () => {
  it('section of a field key / slot', () => {
    expect(sectionKeyOfField('open.tyres.detail')).toBe('open');
    expect(sectionKeyOfField('customer-vehicle.mileage')).toBe('customer-vehicle');
    expect(sectionOfSlot(rental, 'close-hirer')).toBe('close');
    expect(sectionOfSlot(rental, 'ghost')).toBeNull();
  });

  it('a leg completes on its required slots only; slot-less sections never complete', () => {
    expect(completedSignatureSections(rental, [sig('open-ccr')])).toEqual([]);
    expect(completedSignatureSections(rental, [sig('open-hirer')])).toEqual(['open']);
    expect(completedSignatureSections(rental, [sig('open-hirer'), sig('close-hirer')])).toEqual(['open', 'close']);
    expect(completedSignatureSections(swop, [sig('cust-veh-signature')])).toEqual(['customer-vehicle']);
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
