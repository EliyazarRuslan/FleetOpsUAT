import { describe, expect, it, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ getReadPool: vi.fn() }));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { NVarChar: () => 'NVarChar', Date: 'Date' },
}));

import { foldAssignments, isRecoveryJob, jobPairedToEmail, loadAssignedJobsByDay } from './assignments';

describe('isRecoveryJob', () => {
  it('CRSR refs and BREAKDOWN slots are recovery', () => {
    expect(isRecoveryJob('CRSR-1', null)).toBe(true);
    expect(isRecoveryJob(' crsr-2 ', 'AM')).toBe(true);
    expect(isRecoveryJob('CRSVC-1', 'BREAKDOWN')).toBe(true);
    expect(isRecoveryJob('CRSVC-1', 'AM')).toBe(false);
    expect(isRecoveryJob(null, null)).toBe(false);
  });
});

describe('jobPairedToEmail', () => {
  const ws = JSON.stringify([
    { workshop: 'W1', scope: 'S1', ccr: 'Ann', ccrEmail: 'Ann@GB.com' },
    { workshop: 'W2', scope: 'S2' },
  ]);
  it('matches the ccrEmail case-insensitively; ignores junk', () => {
    expect(jobPairedToEmail(ws, 'ann@gb.com')).toBe(true);
    expect(jobPairedToEmail(ws, 'bob@gb.com')).toBe(false);
    expect(jobPairedToEmail('not json', 'ann@gb.com')).toBe(false);
    expect(jobPairedToEmail(null, 'ann@gb.com')).toBe(false);
    expect(jobPairedToEmail(ws, '')).toBe(false);
  });
});

describe('foldAssignments', () => {
  it('dedupes by job id per day, tracks recovery ids and refs', () => {
    const out = foldAssignments([
      { date: '2026-09-04', jobId: 'j1', jobRef: 'CRSVC-1', recovery: false },
      { date: '2026-09-04', jobId: 'j1', jobRef: 'CRSVC-1', recovery: false }, // pair + dispatch → once
      { date: '2026-09-04', jobId: 'j2', jobRef: 'CRSR-2', recovery: true },
      { date: '2026-09-04', jobId: 'bc9', jobRef: null, recovery: true }, // breakdown case without source job
      { date: '2026-09-05', jobId: 'j3', jobRef: '  ', recovery: false },
    ]);
    const fri = out.get('2026-09-04')!;
    expect([...fri.jobIds]).toEqual(['j1', 'j2', 'bc9']);
    expect([...fri.recoveryJobIds]).toEqual(['j2', 'bc9']);
    expect(fri.jobRefs).toEqual(['CRSVC-1', 'CRSR-2', 'bc9']);
    expect(fri.recoveryJobRefs).toEqual(['CRSR-2', 'bc9']);
    expect(out.get('2026-09-05')!.jobRefs).toEqual(['j3']);
  });
});

describe('loadAssignedJobsByDay (mocked pool)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('unions dispatches and email-paired jobs, filtering pairs in TS', async () => {
    const inputs: Record<string, unknown>[] = [];
    m.getReadPool.mockResolvedValue({
      request: () => {
        const captured: Record<string, unknown> = {};
        inputs.push(captured);
        const req = {
          input(name: string, _t: unknown, value: unknown) { captured[name] = value; return req; },
          query: (text: string) => {
            if (text.includes('FROM fc_mobile_dispatches')) {
              return Promise.resolve({ recordset: [
                { d: '2026-09-04', caseType: 'DETAILING', jobId: 'j1', jobRef: 'CRSVC-1', timeSlot: 'AM' },
                { d: '2026-09-04', caseType: 'BREAKDOWN', jobId: 'j5', jobRef: 'CRSR-5', timeSlot: null },
              ] });
            }
            // pair query: one real match, one LIKE false-positive (email inside remarks, not ccrEmail)
            return Promise.resolve({ recordset: [
              { d: '2026-09-04', id: 'j1', jobRef: 'CRSVC-1', timeSlot: 'AM', ws: JSON.stringify([{ workshop: 'W', scope: 'S', ccrEmail: 'ann@gb.com' }]) },
              { d: '2026-09-05', id: 'j7', jobRef: 'CRSVC-7', timeSlot: 'PM', ws: JSON.stringify([{ workshop: 'W', scope: 'S', ccrEmail: 'ann@gb.com' }]) },
              { d: '2026-09-05', id: 'j8', jobRef: 'CRSVC-8', timeSlot: 'PM', ws: JSON.stringify([{ workshop: 'ann@gb.com mentioned', scope: 'S' }]) },
            ] });
          },
        };
        return req;
      },
    });

    const out = await loadAssignedJobsByDay('mu-1', 'Ann@GB.com', '2026-09-01', '2026-09-30');
    expect(out.get('2026-09-04')!.jobIds.size).toBe(2); // j1 once (dispatch + pair), j5
    expect(out.get('2026-09-04')!.recoveryJobRefs).toEqual(['CRSR-5']);
    expect(out.get('2026-09-05')!.jobRefs).toEqual(['CRSVC-7']); // j8 filtered by the TS parse
    const pairInputs = inputs.find((i) => 'emailLike' in i)!;
    expect(pairInputs.emailLike).toBe('%ann@gb.com%');
    expect(pairInputs).toMatchObject({ from: '2026-09-01', to: '2026-09-30' });
  });
});
