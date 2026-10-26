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

import { AppSettingsUnavailable, getBooleanSetting, getNumberSetting, setBooleanSetting } from './appSettings';

beforeEach(() => { m.read.mockReset(); m.write.mockReset(); m.inputs = []; });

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
