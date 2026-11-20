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
    ['2027-01-04', '2027-01-04'],
    ['2027-01-04T08:30', '2027-01-04T08:30'],
    ['2027-01-04T08:30:15', '2027-01-04T08:30:15'],
    ['04/01/2027', null],
    ['2027-1-4', null],
    ['', null],
  ])('reads %j as %j', (raw, expected) => {
    vi.stubEnv('MAXIMO_SYNC_START_AT', raw);
    expect(maximoSyncStartAt()).toBe(expected);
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
