import { describe, it, expect } from 'vitest';
import { SLOT_LABELS, SLOT_LIMITS, slotOrder } from './detailingSlots';

/** Lanes that hold an appointment time and therefore a capacity. */
const TIMED = ['0930', '1130', '1330'];
/** Lanes with no appointment time — uncapped by construction. */
const UNTIMED = ['RETURNS', 'TEST_DRIVE', 'WAITLIST', 'BREAKDOWN'];

describe('slotOrder', () => {
  it('runs timed slots first, then the rail lanes in board order', () => {
    const lanes = [...TIMED, ...UNTIMED];
    const shuffled = [...lanes].reverse();
    expect([...shuffled].sort((a, b) => slotOrder(a) - slotOrder(b))).toEqual(lanes);
  });

  it('places Test Drive between the rental lane and Wait List', () => {
    expect(slotOrder('RETURNS')).toBeLessThan(slotOrder('TEST_DRIVE'));
    expect(slotOrder('TEST_DRIVE')).toBeLessThan(slotOrder('WAITLIST'));
  });

  // Close Rental is a STATE inside the RETURNS lane, not a lane of its own.
  it('has no CLOSE_RENTAL lane', () => {
    expect(SLOT_LABELS.CLOSE_RENTAL).toBeUndefined();
    expect(slotOrder('CLOSE_RENTAL')).toBe(slotOrder('SOMETHING_ELSE'));
  });

  it('sorts an unknown lane last', () => {
    for (const lane of [...TIMED, ...UNTIMED]) {
      expect(slotOrder(lane)).toBeLessThan(slotOrder('SOMETHING_ELSE'));
    }
  });
});

describe('SLOT_LABELS', () => {
  it('labels every lane slotOrder knows about', () => {
    for (const lane of [...TIMED, ...UNTIMED]) {
      expect(SLOT_LABELS[lane]).toBeTruthy();
    }
    expect(SLOT_LABELS.RETURNS).toBe('Open / Close Rental');
    expect(SLOT_LABELS.TEST_DRIVE).toBe('Test Drive / Self Drive');
  });
});

describe('SLOT_LIMITS', () => {
  it('caps the timed slots only', () => {
    expect(Object.keys(SLOT_LIMITS).sort()).toEqual([...TIMED].sort());
  });

  // The board guard, the calendar fill bars and the slot-utilisation report all
  // key capacity off this map, so absence here IS the exclusion.
  it('leaves every untimed lane — including the two new ones — uncapped', () => {
    for (const lane of UNTIMED) {
      expect(Object.hasOwn(SLOT_LIMITS, lane)).toBe(false);
      expect(SLOT_LIMITS[lane]).toBeUndefined();
    }
  });
});
