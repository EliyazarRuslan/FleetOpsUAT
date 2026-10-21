import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  enabled: vi.fn(),
  schema: vi.fn(),
  forVoucher: vi.fn(),
  detail: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({ request: () => ({}) })), sql: {} }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: m.enabled }));
vi.mock('./schema', () => ({ hasVehicleConditionSchema: m.schema }));
vi.mock('./store.read', () => ({ getConditionsForVoucher: m.forVoucher }));
vi.mock('./rows', () => ({ readConditionDetail: m.detail }));

import { loadVoucherPdfConditions } from './pdfConditions';

const c = (id: string, baselineConditionId: string | null = null) => ({ id, baselineConditionId });

beforeEach(() => {
  vi.clearAllMocks();
  m.enabled.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.forVoucher.mockResolvedValue([]);
  m.detail.mockImplementation(async (_e: unknown, id: string) => (id === 'gone' ? null : c(id)));
});

describe('loadVoucherPdfConditions', () => {
  it('returns nothing (no DB read) when the flag is off', async () => {
    m.enabled.mockReturnValue(false);
    expect(await loadVoucherPdfConditions(7, 'mu-1')).toEqual({});
    expect(m.schema).not.toHaveBeenCalled();
    expect(m.forVoucher).not.toHaveBeenCalled();
  });

  it('returns nothing before the migration', async () => {
    m.schema.mockResolvedValue(false);
    expect(await loadVoucherPdfConditions(7, 'mu-1')).toEqual({});
    expect(m.forVoucher).not.toHaveBeenCalled();
  });

  it('reads the caller-owned voucher conditions and only external baselines', async () => {
    m.forVoucher.mockResolvedValue([c('out'), c('in', 'out'), c('in2', 'prev'), c('in3', 'gone')]);
    const res = await loadVoucherPdfConditions(7, 'mu-1');
    expect(m.forVoucher).toHaveBeenCalledWith(7, { mobileUserId: 'mu-1' });
    expect(m.detail.mock.calls.map((call) => call[1])).toEqual(['prev', 'gone']);
    expect(res.conditions).toHaveLength(4);
    expect(res.baselines).toEqual([c('prev')]);
  });

  it('propagates a read failure (generate must not print without its conditions)', async () => {
    m.forVoucher.mockRejectedValue(new Error('db down'));
    await expect(loadVoucherPdfConditions(7, 'mu-1')).rejects.toThrow('db down');
  });
});
