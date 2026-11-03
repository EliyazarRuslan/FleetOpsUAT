import { describe, it, expect } from 'vitest';
import { dailyBuckets } from './dailyBuckets';
import type { StatementRow } from './types';

const row = (over: Partial<StatementRow>): StatementRow => ({
  source: 'detailing', submissionId: 1, jobId: 'J', detailId: null, vehicleNumber: null,
  company: null, jobDate: null, workDate: null, submittedAt: null, numDetails: 1,
  majorClaimTier: null, majorClaimAmount: 0, tripAllowanceTotal: 0,
  vehExpenseAmount: 0, rplExpenseAmount: 0, approvalStatus: 'PENDING', ...over,
});

describe('dailyBuckets', () => {
  const period = { from: '2026-10-12', to: '2026-10-14' };

  it('puts a job on the day it was done, not its planned date', () => {
    const data = dailyBuckets(
      [row({ jobDate: '2026-10-12', workDate: '2026-10-14', tripAllowanceTotal: 29, majorClaimAmount: 25 })],
      period,
    );
    expect(data.map((d) => d.values)).toEqual([
      { trip: 0, major: 0 },
      { trip: 0, major: 0 },
      { trip: 4, major: 25 },
    ]);
  });

  it('skips rejected claims and days outside the period', () => {
    const data = dailyBuckets(
      [
        row({ workDate: '2026-10-13', tripAllowanceTotal: 6, approvalStatus: 'REJECTED' }),
        row({ workDate: '2026-10-20', tripAllowanceTotal: 6 }),
      ],
      period,
    );
    expect(data.every((d) => d.values.trip === 0 && d.values.major === 0)).toBe(true);
  });
});
