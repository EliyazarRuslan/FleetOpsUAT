import { describe, it, expect } from 'vitest';
import {
  MILEAGE_MAX,
  parseMileage,
  validateCurrentMileage,
  serviceProgress,
  formatKm,
} from './mileage';

describe('parseMileage', () => {
  it('parses plain and comma-grouped fleet-master text', () => {
    expect(parseMileage('79858')).toBe(79858);
    expect(parseMileage(' 79,858 ')).toBe(79858);
    expect(parseMileage('79,858 km')).toBe(79858);
    expect(parseMileage(81204)).toBe(81204);
  });

  it('returns null for blanks, placeholders and non-numeric text', () => {
    for (const v of [null, undefined, '', '  ', '#N/A', 'TBC', '12a34', '-5', '1.5', {}]) {
      expect(parseMileage(v)).toBeNull();
    }
  });

  it('rejects zero, non-integers and values above the odometer ceiling', () => {
    expect(parseMileage(0)).toBeNull();
    expect(parseMileage(12.5)).toBeNull();
    expect(parseMileage(MILEAGE_MAX + 1)).toBeNull();
    expect(parseMileage(MILEAGE_MAX)).toBe(MILEAGE_MAX);
  });
});

describe('validateCurrentMileage', () => {
  it('requires a reading', () => {
    expect(validateCurrentMileage('', 79858)).toMatch(/required/i);
  });

  it('rejects an unreadable reading', () => {
    expect(validateCurrentMileage('abc', 79858)).toMatch(/whole number/i);
  });

  it('rejects a reading below the last servicing mileage', () => {
    expect(validateCurrentMileage('79857', 79858)).toMatch(/79,858/);
  });

  it('accepts a reading equal to or above the last servicing mileage', () => {
    expect(validateCurrentMileage('79858', 79858)).toBeNull();
    expect(validateCurrentMileage('81,204', 79858)).toBeNull();
  });

  it('accepts any valid reading when the fleet master has no service mileage', () => {
    expect(validateCurrentMileage('12', null)).toBeNull();
  });
});

describe('serviceProgress', () => {
  it('returns null without a last servicing mileage or a current reading', () => {
    expect(serviceProgress(null, 79858, 89858)).toBeNull();
    expect(serviceProgress(81000, null, 89858)).toBeNull();
  });

  it('reports km since service and distance to the next service', () => {
    expect(serviceProgress(84858, 79858, 89858)).toEqual({
      sinceService: 5000,
      interval: 10000,
      dueIn: 5000,
      ratio: 0.5,
      state: 'ok',
    });
  });

  it('flags a service due within 1,000 km', () => {
    expect(serviceProgress(89000, 79858, 89858)?.state).toBe('due-soon');
  });

  it('flags an overdue service and clamps the ratio at 1', () => {
    const p = serviceProgress(90858, 79858, 89858);
    expect(p).toMatchObject({ dueIn: -1000, ratio: 1, state: 'overdue' });
  });

  it('omits the interval fields when the next service mileage is unknown or invalid', () => {
    expect(serviceProgress(81000, 79858, null)).toEqual({
      sinceService: 1142, interval: null, dueIn: null, ratio: null, state: 'unknown',
    });
    expect(serviceProgress(81000, 79858, 79000)?.state).toBe('unknown');
  });
});

describe('formatKm', () => {
  it('groups thousands', () => {
    expect(formatKm(79858)).toBe('79,858');
    expect(formatKm(1234567)).toBe('1,234,567');
  });
});

describe('validateCurrentMileage — custom floor', () => {
  it('names the floor it was checked against', () => {
    expect(validateCurrentMileage('5000', 5100, 'the handover reading')).toBe('Cannot be less than the handover reading (5,100 km).');
  });
});
