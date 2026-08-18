import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  getReadPool: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' },
}));

import {
  getJobStatement,
  isValidStatementDate,
  isValidStatementMonth,
} from './jobStatement';

interface CapturedRequest {
  inputs: Record<string, unknown>;
  query: string;
}

function mockPool(recordset: Record<string, unknown>[]): CapturedRequest {
  // Captures the MAIN fc_runner_submissions query; the SRT breakdown-claims
  // merge query returns an empty set so row/total assertions stay stable.
  const captured: CapturedRequest = { inputs: {}, query: '' };
  m.getReadPool.mockResolvedValue({
    request: () => ({
      input: (name: string, _type: unknown, value: unknown) => {
        captured.inputs[name] = value;
      },
      query: (text: string) => {
        if (text.includes('fc_breakdown_submissions')) {
          return Promise.resolve({ recordset: [] });
        }
        captured.query = text;
        return Promise.resolve({ recordset });
      },
    }),
  });
  return captured;
}

const baseRow = {
  id: 1,
  job_id: 'J-1',
  submitted_at: new Date('2026-08-10T02:00:00Z'),
  approval_status: 'PENDING',
  num_details: 2,
  major_claim_tier: null,
  major_claim_amount: 0,
  trip_allowance_total: 30,
  veh_expense_amount: 0,
  rpl_expense_amount: 0,
  ccr_email: 'ccr@example.com',
  vehicle_number: 'GBA1234X',
  company: 'Acme',
  detail_id: 'D-1',
  job_date: '2026-08-10',
  ccr_name: 'CCR One',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('isValidStatementMonth', () => {
  it('accepts YYYY-MM', () => {
    expect(isValidStatementMonth('2026-08')).toBe(true);
    expect(isValidStatementMonth('2026-12')).toBe(true);
  });

  it('rejects malformed months', () => {
    expect(isValidStatementMonth('2026-13')).toBe(false);
    expect(isValidStatementMonth('2026-8')).toBe(false);
    expect(isValidStatementMonth('202608')).toBe(false);
  });
});

describe('isValidStatementDate', () => {
  it('accepts real YYYY-MM-DD dates', () => {
    expect(isValidStatementDate('2026-08-12')).toBe(true);
    expect(isValidStatementDate('2024-02-29')).toBe(true); // leap day
  });

  it('rejects malformed or impossible dates', () => {
    expect(isValidStatementDate('2026-8-12')).toBe(false);
    expect(isValidStatementDate('2026-02-30')).toBe(false);
    expect(isValidStatementDate('2026-13-01')).toBe(false);
    expect(isValidStatementDate("2026-08-12'; DROP TABLE x--")).toBe(false);
  });
});

describe('getJobStatement', () => {
  it('filters by month when month is given', async () => {
    const captured = mockPool([baseRow]);
    await getJobStatement({ month: '2026-08' });
    expect(captured.inputs.month).toBe('2026-08');
    expect(captured.query).toContain("'yyyy-MM') = @month");
  });

  it('filters by date range when from/to are given', async () => {
    const captured = mockPool([baseRow]);
    await getJobStatement({ from: '2026-08-10', to: '2026-08-16' });
    expect(captured.inputs.from).toBe('2026-08-10');
    expect(captured.inputs.to).toBe('2026-08-16');
    expect(captured.query).toContain('>= @from');
    expect(captured.query).toContain('<= @to');
    expect(captured.query).not.toContain('@month');
  });

  it('rejects an invalid range date instead of querying', async () => {
    mockPool([]);
    await expect(
      getJobStatement({ from: 'not-a-date', to: '2026-08-16' }),
    ).rejects.toThrow(/invalid/i);
    await expect(
      getJobStatement({ from: '2026-08-16', to: '2026-08-10' }),
    ).rejects.toThrow(/range/i);
  });

  it('excludes REJECTED rows from totals but keeps them listed', async () => {
    mockPool([
      { ...baseRow, id: 1, trip_allowance_total: 30, approval_status: 'APPROVED' },
      { ...baseRow, id: 2, trip_allowance_total: 50, approval_status: 'REJECTED' },
    ]);
    const statement = await getJobStatement({ month: '2026-08' });
    expect(statement.rows).toHaveLength(2);
    expect(statement.totals.jobs).toBe(1);
    expect(statement.totals.tripAllowance).toBe(30);
  });
});
