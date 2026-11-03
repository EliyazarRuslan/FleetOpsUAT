import { describe, it, expect } from 'vitest';
import {
  EARLY_JOB_AMOUNT,
  EARLY_JOB_CUTOFF,
  EARLY_JOB_DEPART_OPENS,
  EARLY_JOB_TAG_LIMIT,
  EARLY_JOB_TIER,
  earlyJobLocksTier,
  earlyJobPays,
  earlyJobState,
  isEarlyJobLog,
} from './earlyStart';

describe('Early Job constants (R7)', () => {
  it('pins the times and the $25 tier', () => {
    expect([EARLY_JOB_TAG_LIMIT, EARLY_JOB_DEPART_OPENS, EARLY_JOB_CUTOFF]).toEqual(['09:15', '07:00', '08:30']);
    expect([EARLY_JOB_TIER, EARLY_JOB_AMOUNT]).toEqual(['25', 25]);
  });
});

describe('earlyJobState', () => {
  it('is UNTAGGED whenever the job bit is not set', () => {
    expect(earlyJobState(null, null)).toBe('UNTAGGED');
    expect(earlyJobState(false, 'ON_TIME')).toBe('UNTAGGED');
  });

  it('is SCHEDULED for a tagged job with no Depart outcome yet', () => {
    expect(earlyJobState(true, null)).toBe('SCHEDULED');
    expect(earlyJobState(true, 'TAGGED')).toBe('SCHEDULED');
    expect(earlyJobState(true, 'UNTAGGED')).toBe('SCHEDULED');
  });

  it('follows the latest outcome row', () => {
    expect(earlyJobState(true, 'ON_TIME')).toBe('ON_TIME');
    expect(earlyJobState(true, 'LATE')).toBe('LATE');
    expect(earlyJobState(true, 'RESTORED')).toBe('RESTORED');
  });
});

describe('earlyJobPays / earlyJobLocksTier', () => {
  it('pays only ON_TIME and RESTORED', () => {
    expect(['SCHEDULED', 'ON_TIME', 'LATE', 'RESTORED', 'UNTAGGED'].map((s) => earlyJobPays(s as never)))
      .toEqual([false, true, false, true, false]);
  });

  it('shows the $25 ticked and locked while SCHEDULED, ON_TIME or RESTORED', () => {
    expect(['SCHEDULED', 'ON_TIME', 'LATE', 'RESTORED', 'UNTAGGED'].map((s) => earlyJobLocksTier(s as never)))
      .toEqual([true, true, false, true, false]);
  });
});

describe('isEarlyJobLog', () => {
  it('accepts only the new decision values (old AUTHORIZED rows are history only — Q3)', () => {
    expect(isEarlyJobLog('LATE')).toBe(true);
    expect(isEarlyJobLog('AUTHORIZED')).toBe(false);
    expect(isEarlyJobLog(null)).toBe(false);
  });
});
