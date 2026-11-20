import { afterEach, describe, expect, it, vi } from 'vitest';
import { TENANT } from '@/lib/tenant';
import {
  BACKFILL_QUOTATION_WO_NUM,
  maximoAlertEmails,
  maximoPilotVendorIds,
  maximoSiteIds,
  maximoSyncMode,
  maximoSyncStartAt,
} from './config';

afterEach(() => vi.unstubAllEnvs());

describe('maximoSyncMode', () => {
  it.each([
    ['', 'off'],
    ['ON', 'off'],
    ['Live ', 'live'],
    ['MOCK', 'mock'],
  ])('reads %j as %s', (raw, expected) => {
    vi.stubEnv('MAXIMO_SYNC_MODE', raw);
    expect(maximoSyncMode()).toBe(expected);
  });

  it('is off when unset', () => {
    vi.stubEnv('MAXIMO_SYNC_MODE', undefined);
    expect(maximoSyncMode()).toBe('off');
  });
});

describe('maximoSyncStartAt', () => {
  it.each([
    ['2027-01-04', '2027-01-04T00:00:00'],
    ['2027-01-04T08:30', '2027-01-04T08:30:00'],
    ['2027-01-04T08:30:15', '2027-01-04T08:30:15'],
    [' 2027-12-31T23:59:59 ', '2027-12-31T23:59:59'],
    ['2028-02-29', '2028-02-29T00:00:00'],
    ['04/01/2027', null],
    ['2027-1-4', null],
    ['', null],
  ])('reads %j as %j', (raw, expected) => {
    vi.stubEnv('MAXIMO_SYNC_START_AT', raw);
    expect(maximoSyncStartAt()).toBe(expected);
  });

  it.each([
    ['a day the month does not have', '2027-02-30'],
    ['29 February outside a leap year', '2027-02-29'],
    ['31 April', '2027-04-31'],
    ['month 13', '2027-13-01'],
    ['month 0', '2027-00-10'],
    ['day 0', '2027-01-00'],
    ['hour 25', '2027-01-04T25:00'],
    ['hour 24', '2027-01-04T24:00'],
    ['minute 60', '2027-01-04T08:60'],
    ['second 60', '2027-01-04T08:30:60'],
  ])('rejects %s (%j): nothing is picked up', (_n, raw) => {
    vi.stubEnv('MAXIMO_SYNC_START_AT', raw);
    expect(maximoSyncStartAt()).toBeNull();
  });
});

describe('maximoSiteIds', () => {
  it('upper-cases and trims a list', () => {
    vi.stubEnv('MAXIMO_SITE_IDS', 'gbe, GBCR');
    expect(maximoSiteIds()).toEqual(['GBE', 'GBCR']);
  });

  it('falls back to the tenant code when nothing is valid', () => {
    vi.stubEnv('MAXIMO_SITE_IDS', "GBE'; DROP");
    expect(maximoSiteIds()).toEqual([TENANT.code]);
  });

  it('falls back to the tenant code when unset', () => {
    vi.stubEnv('MAXIMO_SITE_IDS', undefined);
    expect(maximoSiteIds()).toEqual([TENANT.code]);
  });
});

describe('maximoPilotVendorIds', () => {
  it('trims and drops blanks', () => {
    vi.stubEnv('MAXIMO_SYNC_PILOT_VENDOR_IDS', ' vnd_a ,, vnd_b ');
    expect(maximoPilotVendorIds()).toEqual(['vnd_a', 'vnd_b']);
  });

  it('drops entries over 100 characters', () => {
    vi.stubEnv('MAXIMO_SYNC_PILOT_VENDOR_IDS', `${'x'.repeat(101)},ok`);
    expect(maximoPilotVendorIds()).toEqual(['ok']);
  });

  it('is empty when unset (all jobs)', () => {
    vi.stubEnv('MAXIMO_SYNC_PILOT_VENDOR_IDS', undefined);
    expect(maximoPilotVendorIds()).toEqual([]);
  });
});

describe('maximoAlertEmails', () => {
  it('keeps only entries with exactly one @', () => {
    vi.stubEnv('MAXIMO_ALERT_EMAILS', 'a@x.sg, nope, b@@x.sg');
    expect(maximoAlertEmails()).toEqual(['a@x.sg']);
  });
});

describe('BACKFILL_QUOTATION_WO_NUM', () => {
  it('is on (owner approved 2026-11-20)', () => {
    expect(BACKFILL_QUOTATION_WO_NUM).toBe(true);
  });
});
