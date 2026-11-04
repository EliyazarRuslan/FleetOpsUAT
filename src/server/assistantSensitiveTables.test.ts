import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const query = vi.fn();
  return { query, getReadPool: vi.fn(async () => ({ request: () => ({ query }) })) };
});
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));

import { findSensitiveTable, resetSensitiveTableCache, sensitiveTables, STATIC_SENSITIVE_TABLES } from './assistantSensitiveTables';

const TEN_MIN = 10 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T00:00:00Z'));
  m.query.mockReset();
  resetSensitiveTableCache();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('sensitiveTables cache', () => {
  it('keeps the last good dynamic set (plus static) when an expired refresh fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    m.query.mockResolvedValueOnce({ recordset: [{ TABLE_NAME: 'fc_partner_credentials' }] });
    expect((await sensitiveTables()).has('fc_partner_credentials')).toBe(true);

    vi.setSystemTime(Date.now() + TEN_MIN + 1);
    m.query.mockRejectedValue(new Error('timeout'));
    const afterFailure = await sensitiveTables();
    expect(afterFailure.has('fc_partner_credentials')).toBe(true);
    for (const t of STATIC_SENSITIVE_TABLES) expect(afterFailure.has(t)).toBe(true);
    expect(warn).toHaveBeenCalled();

    // Still the union on later failures, and it retries each call until a refresh succeeds.
    expect((await sensitiveTables()).has('fc_partner_credentials')).toBe(true);
    expect(m.query).toHaveBeenCalledTimes(3);

    m.query.mockResolvedValueOnce({ recordset: [{ TABLE_NAME: 'fc_other_secrets' }] });
    const refreshed = await sensitiveTables();
    expect(refreshed.has('fc_other_secrets')).toBe(true);
    expect(refreshed.has('fc_partner_credentials')).toBe(false);
  });

  it('uses the static list when the very first lookup fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    m.query.mockRejectedValue(new Error('down'));
    expect([...(await sensitiveTables())].sort()).toEqual([...STATIC_SENSITIVE_TABLES].sort());
  });
});

describe('odd table names', () => {
  it('keeps names with spaces or hyphens (lowercased) and matches them literally', async () => {
    m.query.mockResolvedValueOnce({ recordset: [{ TABLE_NAME: 'Partner Keys' }, { TABLE_NAME: 'svc-tokens' }, { TABLE_NAME: 'a.b(c)' }] });
    const set = await sensitiveTables();
    expect(set.has('partner keys')).toBe(true);
    expect(set.has('svc-tokens')).toBe(true);
    expect(set.has('a.b(c)')).toBe(true);
    expect(findSensitiveTable('SELECT * FROM [Partner Keys]', set)).toBe('Partner Keys');
    expect(findSensitiveTable('SELECT * FROM [svc-tokens]', set)).toBe('svc-tokens');
    expect(findSensitiveTable('SELECT * FROM [a.b(c)]', set)).toBe('a.b(c)');
    // Regex metacharacters are escaped: '.' does not match any character.
    expect(findSensitiveTable('SELECT * FROM [aXb(c)]', set)).toBeNull();
  });
});
