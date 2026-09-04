import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { LedgerDeduction } from '@/lib/earningsLedger/types';

const m = vi.hoisted(() => ({ getReadPool: vi.fn(), getPool: vi.fn() }));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Decimal: () => 'Decimal', Int: 'Int', Date: 'Date' },
}));

import {
  addDeduction,
  deductionCategory,
  deleteDeduction,
  DeductionInputError,
  isLedgerTargetKind,
  listDeductions,
  splitDeductionsByCategory,
} from './deductions';

const ded = (over: Partial<LedgerDeduction>): LedgerDeduction => ({
  id: 1, date: '2026-09-04', targetKind: 'JOB', targetRef: 'r1', amount: 5, remarks: 'x', byName: null, at: '',
  ...over,
});

function poolWith(query: (text: string, inputs: Record<string, unknown>) => Promise<unknown>) {
  return {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, value: unknown) { inputs[name] = value; return req; },
        query: (text: string) => query(text, inputs),
      };
      return req;
    },
  };
}

describe('deductionCategory / splitDeductionsByCategory', () => {
  const lookup = (id: string) => (id === 'rec' ? 'RECOVERY' as const : id === 'det' ? 'DETAILING' as const : undefined);

  it('JOB follows the report category, DETAILING when unknown', () => {
    expect(deductionCategory(ded({ targetRef: 'rec' }), lookup)).toBe('RECOVERY');
    expect(deductionCategory(ded({ targetRef: 'det' }), lookup)).toBe('DETAILING');
    expect(deductionCategory(ded({ targetRef: 'zzz' }), lookup)).toBe('DETAILING');
  });

  it('DAILY_WD / SATURDAY follow targetRef; ROSTER_DUTY is RECOVERY; DAY is DETAILING', () => {
    expect(deductionCategory(ded({ targetKind: 'DAILY_WD', targetRef: 'RECOVERY' }), lookup)).toBe('RECOVERY');
    expect(deductionCategory(ded({ targetKind: 'SATURDAY', targetRef: 'DETAILING' }), lookup)).toBe('DETAILING');
    expect(deductionCategory(ded({ targetKind: 'SATURDAY', targetRef: 'junk' }), lookup)).toBe('DETAILING');
    expect(deductionCategory(ded({ targetKind: 'ROSTER_DUTY', targetRef: null }), lookup)).toBe('RECOVERY');
    expect(deductionCategory(ded({ targetKind: 'DAY', targetRef: null }), lookup)).toBe('DETAILING');
  });

  it('splits and rounds per table', () => {
    const out = splitDeductionsByCategory(
      [
        ded({ targetRef: 'rec', amount: 1.1 }),
        ded({ targetKind: 'ROSTER_DUTY', targetRef: null, amount: 2.2 }),
        ded({ targetKind: 'DAILY_WD', targetRef: 'DETAILING', amount: 3.3 }),
        ded({ targetKind: 'DAY', targetRef: null, amount: 0.1 }),
      ],
      lookup,
    );
    expect(out).toEqual({ detailing: 3.4, recovery: 3.3 });
  });

  it('isLedgerTargetKind guards the five kinds', () => {
    expect(isLedgerTargetKind('JOB')).toBe(true);
    expect(isLedgerTargetKind('DAY')).toBe(true);
    expect(isLedgerTargetKind('NOPE')).toBe(false);
    expect(isLedgerTargetKind(3)).toBe(false);
  });
});

describe('listDeductions', () => {
  beforeEach(() => vi.clearAllMocks());

  it('maps rows and scopes by lower-cased email + inclusive window', async () => {
    let seen: Record<string, unknown> = {};
    m.getReadPool.mockResolvedValue(poolWith((text, inputs) => {
      seen = inputs;
      expect(text).toContain('fc_timesheet_deductions');
      return Promise.resolve({ recordset: [
        { id: 7, d: '2026-09-04', targetKind: 'DAILY_WD', targetRef: 'RECOVERY', amount: '10.00', remarks: 'no show', byName: 'Ann', at: new Date('2026-09-04T02:00:00Z') },
      ] });
    }));
    const rows = await listDeductions('CCR@GB.com', '2026-09-01', '2026-09-30');
    expect(seen).toEqual({ email: 'ccr@gb.com', from: '2026-09-01', to: '2026-09-30' });
    expect(rows).toEqual([
      { id: 7, date: '2026-09-04', targetKind: 'DAILY_WD', targetRef: 'RECOVERY', amount: 10, remarks: 'no show', byName: 'Ann', at: '2026-09-04T02:00:00.000Z' },
    ]);
  });

  it('tolerates a missing table: returns [] and logs once', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.getReadPool.mockResolvedValue(poolWith(() => Promise.reject(new Error("Invalid object name 'fc_timesheet_deductions'"))));
    expect(await listDeductions('a@b.c', '2026-09-01', '2026-09-30')).toEqual([]);
    expect(await listDeductions('a@b.c', '2026-09-01', '2026-09-30')).toEqual([]);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
});

describe('addDeduction / deleteDeduction', () => {
  beforeEach(() => vi.clearAllMocks());

  const base = {
    email: 'CCR@gb.com', date: '2026-09-04', targetKind: 'JOB' as const, targetRef: 'r1', amount: 5.005,
    remarks: '  spoiled  ', byUserId: 3, byName: 'Ann',
  };

  it('rejects bad input before touching the pool', async () => {
    await expect(addDeduction({ ...base, amount: 0 })).rejects.toBeInstanceOf(DeductionInputError);
    await expect(addDeduction({ ...base, remarks: ' ' })).rejects.toBeInstanceOf(DeductionInputError);
    await expect(addDeduction({ ...base, targetKind: 'DAILY_WD', targetRef: 'nope' })).rejects.toBeInstanceOf(DeductionInputError);
    await expect(addDeduction({ ...base, targetKind: 'JOB', targetRef: null })).rejects.toBeInstanceOf(DeductionInputError);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('inserts with rounded amount, trimmed remarks, lower-cased email and returns the row', async () => {
    let seen: Record<string, unknown> = {};
    m.getPool.mockResolvedValue(poolWith((text, inputs) => {
      seen = inputs;
      expect(text).toContain('INSERT INTO fc_timesheet_deductions');
      return Promise.resolve({ recordset: [{ id: 42, at: new Date('2026-09-04T03:00:00Z') }] });
    }));
    const row = await addDeduction(base);
    expect(seen).toMatchObject({ email: 'ccr@gb.com', kind: 'JOB', ref: 'r1', amount: 5.01, remarks: 'spoiled', byId: 3, byName: 'Ann' });
    expect(row).toEqual({
      id: 42, date: '2026-09-04', targetKind: 'JOB', targetRef: 'r1', amount: 5.01, remarks: 'spoiled', byName: 'Ann', at: '2026-09-04T03:00:00.000Z',
    });
  });

  it('ROSTER_DUTY / DAY rows store a null targetRef', async () => {
    let seen: Record<string, unknown> = {};
    m.getPool.mockResolvedValue(poolWith((_t, inputs) => {
      seen = inputs;
      return Promise.resolve({ recordset: [{ id: 1, at: new Date() }] });
    }));
    await addDeduction({ ...base, targetKind: 'ROSTER_DUTY', targetRef: 'ignored' });
    expect(seen.ref).toBeNull();
  });

  it('delete is scoped to the email and returns null when nothing matched', async () => {
    let seen: Record<string, unknown> = {};
    m.getPool.mockResolvedValue(poolWith((text, inputs) => {
      seen = inputs;
      expect(text).toContain('LOWER(email) = @email');
      return Promise.resolve({ recordset: [] });
    }));
    expect(await deleteDeduction(9, 'Other@gb.com')).toBeNull();
    expect(seen).toEqual({ id: 9, email: 'other@gb.com' });
  });
});
