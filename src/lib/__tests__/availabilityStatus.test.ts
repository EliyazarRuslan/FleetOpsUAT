import { describe, it, expect } from 'vitest';
import {
  AVAILABILITY_STATUS_META,
  AVAILABILITY_STATUS_OPTIONS,
  AVAILABILITY_TABS,
  canonicalAvailabilityStatus,
  SOURCE_TAB_DB,
  availabilityStatusTone,
} from '../availabilityStatus';

describe('availabilityStatusTone', () => {
  it('maps Available to success', () => {
    expect(availabilityStatusTone('Available')).toBe('success');
  });

  it('maps rental/on-hire statuses to info', () => {
    expect(availabilityStatusTone('Short Term')).toBe('info');
    expect(availabilityStatusTone('AIG Short Term')).toBe('info');
    expect(availabilityStatusTone('Long Term')).toBe('info');
    expect(availabilityStatusTone('LT')).toBe('info');
    expect(availabilityStatusTone('C&C LOU')).toBe('info');
    expect(availabilityStatusTone('Replacement')).toBe('info');
  });

  it('maps in-use statuses to info and reserved statuses to neutral', () => {
    expect(availabilityStatusTone('Interim')).toBe('info');
    expect(availabilityStatusTone('Test Drive')).toBe('info');
    expect(availabilityStatusTone('Reserved For Replacement')).toBe('neutral');
    expect(availabilityStatusTone('Reserved for Long Term')).toBe('neutral');
    expect(availabilityStatusTone('Reserved for Consignment')).toBe('neutral');
  });

  it('maps pending statuses and Workshop to warning, never the Reserved tone', () => {
    expect(availabilityStatusTone('Workshop')).not.toBe(availabilityStatusTone('Reserved For Replacement'));
    expect(availabilityStatusTone('Pending Close Rental')).toBe('warning');
    expect(availabilityStatusTone('Pending QC')).toBe('warning');
    expect(availabilityStatusTone('Workshop')).toBe('warning');
  });

  it('maps Pending Repair (damage billing, spec 2026-10-26 A5) to the Workshop tone', () => {
    expect(availabilityStatusTone('Pending Repair')).toBe('warning');
    expect(availabilityStatusTone('Pending Repair')).toBe(availabilityStatusTone('Workshop'));
    expect(availabilityStatusTone('pending  repair')).toBe('warning');
  });

  it('maps disposal/off-fleet statuses to danger', () => {
    expect(availabilityStatusTone('Reserved for Disposal')).toBe('danger');
    expect(availabilityStatusTone('Confirmed to Dispose')).toBe('danger');
    expect(availabilityStatusTone('Pending Dealer collection')).toBe('danger');
    expect(availabilityStatusTone('REPO')).toBe('danger');
    expect(availabilityStatusTone('Laid up')).toBe('danger');
  });

  it('maps internal-use statuses to neutral', () => {
    expect(availabilityStatusTone('Staff')).toBe('neutral');
    expect(availabilityStatusTone('Limo')).toBe('neutral');
    expect(availabilityStatusTone('Safe Keep')).toBe('neutral');
    expect(availabilityStatusTone('LT Standby')).toBe('neutral');
  });

  it('matches the canonical double-space "Reserved  for Short Term"', () => {
    expect(availabilityStatusTone('Reserved  for Short Term')).toBe('neutral');
  });

  it('matches single-space and extra-space variants of the double-space status', () => {
    expect(availabilityStatusTone('Reserved for Short Term')).toBe('neutral');
    expect(availabilityStatusTone('Reserved   for   Short   Term')).toBe('neutral');
  });

  it('is case-insensitive', () => {
    expect(availabilityStatusTone('available')).toBe('success');
    expect(availabilityStatusTone('AVAILABLE')).toBe('success');
    expect(availabilityStatusTone('workSHOP')).toBe('warning');
    expect(availabilityStatusTone('repo')).toBe('danger');
    expect(availabilityStatusTone('lt standby')).toBe('neutral');
  });

  it('ignores leading/trailing whitespace', () => {
    expect(availabilityStatusTone('  Available  ')).toBe('success');
    expect(availabilityStatusTone('\tLong Term\n')).toBe('info');
  });

  it('returns neutral for unknown, null, and empty values', () => {
    expect(availabilityStatusTone('Not A Real Status')).toBe('neutral');
    expect(availabilityStatusTone(null)).toBe('neutral');
    expect(availabilityStatusTone('')).toBe('neutral');
    expect(availabilityStatusTone('   ')).toBe('neutral');
  });
});

describe('AVAILABILITY_STATUS_META', () => {
  it('carries legend descriptions for annotated statuses', () => {
    expect(AVAILABILITY_STATUS_META['Reserved For Replacement'].description).toBe(
      'Replacement booked in advance due to change of season',
    );
    expect(AVAILABILITY_STATUS_META['Reserved for Disposal'].description).toBe(
      'Mark for Dispose still can use',
    );
    expect(AVAILABILITY_STATUS_META['Confirmed to Dispose'].description).toBe(
      'Sold, pending Dealer collection',
    );
    expect(AVAILABILITY_STATUS_META['LT Standby'].description).toBe(
      'Replacement park at Customer place',
    );
    expect(AVAILABILITY_STATUS_META['Pending Dealer collection'].description).toBe('Sold');
  });

  it('uses the canonical double-space key for Reserved  for Short Term', () => {
    expect(AVAILABILITY_STATUS_META['Reserved  for Short Term']).toBeDefined();
    expect(AVAILABILITY_STATUS_META['Reserved  for Short Term'].tone).toBe('neutral');
  });
});

describe('AVAILABILITY_STATUS_OPTIONS', () => {
  it('offers Pending Repair right after Pending QC and resolves its spellings', () => {
    const i = AVAILABILITY_STATUS_OPTIONS.indexOf('Pending Repair');
    expect(i).toBe(AVAILABILITY_STATUS_OPTIONS.indexOf('Pending QC') + 1);
    expect(canonicalAvailabilityStatus(' pending repair ')).toBe('Pending Repair');
  });
});

describe('AVAILABILITY_TABS / SOURCE_TAB_DB', () => {
  it('defines the four tabs in order', () => {
    expect(AVAILABILITY_TABS.map((t) => t.key)).toEqual(['close-rental', 'available', 'loust', 'long-term']);
    expect(AVAILABILITY_TABS.map((t) => t.label)).toEqual([
      'Close Rental',
      'Available / ST / TD / Workshop',
      'LOUST',
      'Long Term',
    ]);
  });

  it('maps every tab key to its source_tab DB value', () => {
    expect(SOURCE_TAB_DB['close-rental']).toBe('CLOSE_RENTAL');
    expect(SOURCE_TAB_DB.available).toBe('AVAILABLE');
    expect(SOURCE_TAB_DB.loust).toBe('LOUST');
    expect(SOURCE_TAB_DB['long-term']).toBe('LONG_TERM');
  });
});
