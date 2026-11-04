import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), inputs: [] as Record<string, unknown>[] }));
vi.mock('@/lib/db', () => {
  const pool = (query: ReturnType<typeof vi.fn>) => ({
    request: () => {
      const inputs: Record<string, unknown> = {};
      m.inputs.push(inputs);
      const r = { input: (n: string, _t: unknown, v: unknown) => { inputs[n] = v; return r; }, query };
      return r;
    },
  });
  return {
    getReadPool: vi.fn(async () => pool(m.read)),
    getPool: vi.fn(async () => pool(m.write)),
    sql: { NVarChar: () => 'nv', Int: 'int' },
  };
});

import {
  AppSettingsUnavailable,
  getBooleanSetting,
  getEnumSetting,
  getNumberSetting,
  setBooleanSetting,
  setEnumSetting,
  setNumberSetting,
} from './appSettings';
import { getPool, getReadPool } from '@/lib/db';

beforeEach(() => { m.read.mockReset(); m.write.mockReset(); m.inputs = []; vi.mocked(getPool).mockClear(); vi.mocked(getReadPool).mockClear(); });

describe('getBooleanSetting', () => {
  it.each([['true', true], ['false', false]])('stored %s → %s', async (value, expected) => {
    m.read.mockResolvedValue({ recordset: [{ value }] });
    expect(await getBooleanSetting('quotation.legacy_link_enabled')).toBe(expected);
    expect(m.inputs[0]).toEqual({ key: 'quotation.legacy_link_enabled' });
  });
  it.each([[[]], [[{ value: null }]], [[{ value: 'garbage' }]]])('missing / table absent / unreadable → default true', async (recordset) => {
    m.read.mockResolvedValue({ recordset });
    expect(await getBooleanSetting('quotation.legacy_link_enabled')).toBe(true);
  });
  it('guards for a missing table in SQL', async () => {
    m.read.mockResolvedValue({ recordset: [] });
    await getBooleanSetting('quotation.legacy_link_enabled');
    expect(m.read.mock.calls[0][0]).toContain("OBJECT_ID('fc_app_settings') IS NULL");
  });
});

describe('setBooleanSetting', () => {
  it('upserts the JSON text value with the actor', async () => {
    m.write.mockResolvedValue({ recordset: [{ ok: 1 }] });
    await setBooleanSetting('quotation.legacy_link_enabled', false, 7);
    expect(m.inputs[0]).toEqual({ key: 'quotation.legacy_link_enabled', value: 'false', userId: 7 });
    expect(m.write.mock.calls[0][0]).toContain('MERGE fc_app_settings');
  });
  it('refuses while the table is absent', async () => {
    m.write.mockResolvedValue({ recordset: [{ ok: 0 }] });
    await expect(setBooleanSetting('quotation.legacy_link_enabled', true, 7)).rejects.toBeInstanceOf(AppSettingsUnavailable);
  });
});

describe('getNumberSetting', () => {
  it('reads the stored JSON number', async () => {
    m.read.mockResolvedValue({ recordset: [{ value: '0.08' }] });
    expect(await getNumberSetting('damage_billing.gst_rate')).toBe(0.08);
    expect(m.inputs[0]).toEqual({ key: 'damage_billing.gst_rate' });
  });
  it.each([[[]], [[{ value: null }]], [[{ value: 'abc' }]], [[{ value: '1.5' }]], [[{ value: '-0.1' }]]])(
    'missing / table absent / out of range %j → default 0.09',
    async (recordset) => {
      m.read.mockResolvedValue({ recordset });
      expect(await getNumberSetting('damage_billing.gst_rate')).toBe(0.09);
    },
  );
});

describe('getEnumSetting', () => {
  it.each([[[]], [[{ value: null }]]])('row or table missing %j → warn', async (recordset) => {
    m.read.mockResolvedValue({ recordset });
    expect(await getEnumSetting('preopen.enforcement')).toBe('warn');
    expect(m.inputs[0]).toEqual({ key: 'preopen.enforcement' });
    expect(m.read.mock.calls[0][0]).toContain("OBJECT_ID('fc_app_settings') IS NULL");
  });
  it('stored block → block', async () => {
    m.read.mockResolvedValue({ recordset: [{ value: 'block' }] });
    expect(await getEnumSetting('preopen.enforcement')).toBe('block');
  });
  it('unknown stored value → warn', async () => {
    m.read.mockResolvedValue({ recordset: [{ value: 'strict' }] });
    expect(await getEnumSetting('preopen.enforcement')).toBe('warn');
  });
  it('uses the read pool', async () => {
    m.read.mockResolvedValue({ recordset: [] });
    await getEnumSetting('preopen.enforcement');
    expect(getReadPool).toHaveBeenCalledTimes(1);
    expect(getPool).not.toHaveBeenCalled();
  });
});

describe('setEnumSetting', () => {
  it('writes the value with the actor', async () => {
    m.write.mockResolvedValue({ recordset: [{ ok: 1 }] });
    await setEnumSetting('preopen.enforcement', 'block', 7);
    expect(m.inputs[0]).toEqual({ key: 'preopen.enforcement', value: 'block', userId: 7 });
    expect(m.write.mock.calls[0][0]).toContain('MERGE fc_app_settings');
  });
  it('refuses while the table is absent', async () => {
    m.write.mockResolvedValue({ recordset: [{ ok: 0 }] });
    await expect(setEnumSetting('preopen.enforcement', 'block', 7)).rejects.toBeInstanceOf(AppSettingsUnavailable);
  });
  it('refuses an unlisted value with no write', async () => {
    await expect(
      setEnumSetting('preopen.enforcement', 'strict' as unknown as 'block', 7),
    ).rejects.toBeInstanceOf(RangeError);
    expect(getPool).not.toHaveBeenCalled();
    expect(m.write).not.toHaveBeenCalled();
  });
});

describe('pre-open number settings', () => {
  it('tyre max age defaults to 5 via the read pool', async () => {
    m.read.mockResolvedValue({ recordset: [] });
    expect(await getNumberSetting('preopen.tyre_max_age_years')).toBe(5);
    expect(getReadPool).toHaveBeenCalledTimes(1);
    expect(getPool).not.toHaveBeenCalled();
  });
  it('tread replace defaults to 3.0', async () => {
    m.read.mockResolvedValue({ recordset: [] });
    expect(await getNumberSetting('preopen.tread_replace_mm')).toBe(3);
  });
});

describe('setNumberSetting', () => {
  it('writes the value as text with the actor', async () => {
    m.write.mockResolvedValue({ recordset: [{ ok: 1 }] });
    await setNumberSetting('preopen.tread_replace_mm', 2.5, 7);
    expect(m.inputs[0]).toEqual({ key: 'preopen.tread_replace_mm', value: '2.5', userId: 7 });
    expect(m.write.mock.calls[0][0]).toContain('MERGE fc_app_settings');
  });
  it.each([1.5, 10.5, Number.NaN, Number.POSITIVE_INFINITY])('refuses %s with no write', async (value) => {
    await expect(setNumberSetting('preopen.tread_replace_mm', value, 7)).rejects.toBeInstanceOf(RangeError);
    expect(getPool).not.toHaveBeenCalled();
    expect(m.write).not.toHaveBeenCalled();
  });
  it('refuses while the table is absent', async () => {
    m.write.mockResolvedValue({ recordset: [{ ok: 0 }] });
    await expect(setNumberSetting('preopen.tyre_max_age_years', 4, 7)).rejects.toBeInstanceOf(AppSettingsUnavailable);
  });
});
