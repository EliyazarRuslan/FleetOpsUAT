import { describe, it, expect } from 'vitest';
import {
  classifyEarlyStart,
  minutesBeforeCutoff,
  startedBeforeCutoff,
  withEarlyStartTier,
  withoutEarlyStartTier,
  type EarlyStartVisit,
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

// ISO UTC instants; SGT = UTC+8.
const at = (sgHhmm: string) => {
  const [h, m] = sgHhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 9, 13, h - 8, m)).toISOString();
};

describe('startedBeforeCutoff', () => {
  it('is strictly before 08:30 Singapore time', () => {
    expect(startedBeforeCutoff(at('08:29'))).toBe(true);
    expect(startedBeforeCutoff(at('08:30'))).toBe(false);
    expect(startedBeforeCutoff(at('06:05'))).toBe(true);
  });

  it('is false without a usable Start stamp', () => {
    expect(startedBeforeCutoff(null)).toBe(false);
    expect(startedBeforeCutoff('not a date')).toBe(false);
  });
});

describe('minutesBeforeCutoff', () => {
  it('counts the minutes Traffic is judging', () => {
    expect(minutesBeforeCutoff(at('07:52'))).toBe(38);
    expect(minutesBeforeCutoff(at('08:45'))).toBe(0);
  });
});

describe('tier CSV edits', () => {
  it('adds the $25 token and keeps the SRT $32 token', () => {
    expect(withEarlyStartTier(null)).toBe('25');
    expect(withEarlyStartTier('32')).toBe('32,25');
  });

  it('removes only the $25 token', () => {
    expect(withoutEarlyStartTier('25')).toBeNull();
    expect(withoutEarlyStartTier('32,25')).toBe('32');
    expect(withoutEarlyStartTier(null)).toBeNull();
  });
});

const visit = (over: Partial<EarlyStartVisit> = {}): EarlyStartVisit => ({
  jobRef: 'DTL0000412-02',
  timeSlot: '0930',
  visitSeq: 2,
  firstSeq: 1,
  startedAt: at('07:52'),
  reportTier: null,
  decision: null,
  ...over,
});

describe('classifyEarlyStart', () => {
  it('makes a pre-08:30 CCR visit a PENDING candidate', () => {
    expect(classifyEarlyStart(visit())).toEqual({ candidate: true, state: 'PENDING' });
  });

  it('ignores visits started from 08:30', () => {
    expect(classifyEarlyStart(visit({ startedAt: at('08:30') })).candidate).toBe(false);
  });

  it('ignores the SRT recovery visit (first visit of a recovery job) — CCR only', () => {
    expect(classifyEarlyStart(visit({ jobRef: 'CRSR0000065-01', visitSeq: 1 })).candidate).toBe(false);
    expect(classifyEarlyStart(visit({ timeSlot: 'BREAKDOWN', visitSeq: 1 })).candidate).toBe(false);
    // A later CCR leg on a recovery job is detailing work and still counts.
    expect(classifyEarlyStart(visit({ jobRef: 'CRSR0000065-02', visitSeq: 2 })).candidate).toBe(true);
  });

  it('never double-pays a visit the automatic rule already paid', () => {
    expect(classifyEarlyStart(visit({ reportTier: '40' })).candidate).toBe(false);
    expect(classifyEarlyStart(visit({ reportTier: '25' })).candidate).toBe(false);
  });

  it('reports the latest Traffic decision', () => {
    expect(classifyEarlyStart(visit({ reportTier: '25', decision: 'AUTHORIZED' }))).toEqual({ candidate: true, state: 'AUTHORIZED' });
    expect(classifyEarlyStart(visit({ decision: 'DECLINED' }))).toEqual({ candidate: true, state: 'DECLINED' });
  });
});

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
