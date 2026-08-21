import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ getReadPool: vi.fn(), findFirst: vi.fn() }));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { NVarChar: (n: number) => `NVarChar(${n})` },
}));
vi.mock('@/server/db', () => ({
  db: { detailingReport: { findFirst: m.findFirst } },
}));

import {
  deriveDetailingLock,
  getDetailingLock,
  type DetailingLockRow,
} from './completionLock';

const CALLER = { fullName: 'Ravi Kumar', email: 'ravi@goldbellcorp.com' };
const OTHER = { ccr: 'Siti Noor', ccrEmail: 'siti@goldbellcorp.com' };

function row(over: Partial<DetailingLockRow> = {}): DetailingLockRow {
  return {
    status: 'IN_PROGRESS',
    reopenStatus: null,
    reopenRequestedAt: null,
    workshopScopes: null,
    callerFiledReport: false,
    ...over,
  };
}

function scopes(...pairs: Record<string, unknown>[]): string {
  return JSON.stringify(
    pairs.map((p) => ({ workshop: 'CITY TYRE', scope: 'Change Of Tyre', ...p })),
  );
}

describe('deriveDetailingLock', () => {
  it('leaves an in-progress job with no workshop pairs writable', () => {
    expect(deriveDetailingLock(row(), CALLER)).toEqual({ locked: false });
  });

  it('locks a whole-job COMPLETED', () => {
    const lock = deriveDetailingLock(row({ status: 'COMPLETED' }), CALLER);
    expect(lock.locked).toBe(true);
    expect(lock.locked && lock.reason).toContain('already completed');
  });

  it('locks when every visit assigned to the caller is completed', () => {
    const lock = deriveDetailingLock(
      row({
        workshopScopes: scopes(
          { ccrEmail: CALLER.email, ccr: CALLER.fullName, completed: true },
          { ...OTHER, completed: false },
        ),
      }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
    expect(lock.locked && lock.reason).toContain('already completed your part');
  });

  it('stays writable while the caller still has an outstanding visit', () => {
    const lock = deriveDetailingLock(
      row({
        workshopScopes: scopes(
          { ccrEmail: CALLER.email, completed: true },
          { ccrEmail: CALLER.email, completed: false },
        ),
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('ignores other CCRs’ completed visits', () => {
    const lock = deriveDetailingLock(
      row({ workshopScopes: scopes({ ...OTHER, completed: true }) }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('does not lock on an unsuccessful visit — the CCR still owes a return', () => {
    const lock = deriveDetailingLock(
      row({
        workshopScopes: scopes({ ccrEmail: CALLER.email, unsuccessful: true }),
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('matches legacy pairs by name when they carry no email', () => {
    const lock = deriveDetailingLock(
      row({ workshopScopes: scopes({ ccr: 'ravi kumar', completed: true }) }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
  });

  it('reopens the form after a CCE-approved reopen, completed pairs and all', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'IN_PROGRESS',
        reopenStatus: null,
        reopenRequestedAt: new Date('2026-07-29T02:00:00Z'),
        workshopScopes: scopes({ ccrEmail: CALLER.email, completed: true }),
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('keeps a completed job locked while its reopen request is still pending', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'COMPLETED',
        reopenStatus: 'PENDING',
        reopenRequestedAt: new Date('2026-07-29T02:00:00Z'),
      }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
  });

  it('keeps a completed job locked after its reopen request was rejected', () => {
    // Rejection clears reopen_status but leaves the job COMPLETED.
    const lock = deriveDetailingLock(
      row({
        status: 'COMPLETED',
        reopenStatus: null,
        reopenRequestedAt: new Date('2026-07-29T02:00:00Z'),
      }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
  });

  it('locks once this CCR has filed their report, even on an open job', () => {
    const lock = deriveDetailingLock(
      row({ status: 'IN_PROGRESS', callerFiledReport: true }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
    expect(lock.locked && lock.reason).toContain('already submitted your report');
  });

  it('closes the collect-back leg once the report is filed', () => {
    const lock = deriveDetailingLock(
      row({ status: 'READY_RETURN', callerFiledReport: true }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
  });

  it('stays writable after a filed report when the caller holds a NEW open visit', () => {
    // Multi-visit flow: the SRT filed the recovery report, then the CCE hands
    // them a later-added scope (or the collect-back leg) — that visit must
    // not be sealed by the earlier report.
    const lock = deriveDetailingLock(
      row({
        status: 'IN_PROGRESS',
        callerFiledReport: true,
        workshopScopes: scopes(
          { ccrEmail: CALLER.email, completed: true },
          { ccrEmail: CALLER.email, scope: 'City Auto', completed: false },
        ),
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('keeps the collect-back leg open for the report-filer holding the return visit', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'READY_RETURN',
        callerFiledReport: true,
        workshopScopes: scopes(
          { ccrEmail: CALLER.email, completed: true },
          { ccrEmail: CALLER.email, scope: 'Returning of Vehicle', completed: false },
        ),
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('seals the form again once the post-report visit completes', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'IN_PROGRESS',
        callerFiledReport: true,
        workshopScopes: scopes(
          { ccrEmail: CALLER.email, completed: true },
          { ccrEmail: CALLER.email, scope: 'City Auto', completed: true },
        ),
      }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
    expect(lock.locked && lock.reason).toContain('already submitted your report');
  });

  it('lets an approved reopen back in even though the report was filed', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'IN_PROGRESS',
        reopenRequestedAt: new Date('2026-07-29T02:00:00Z'),
        callerFiledReport: true,
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('keeps the collect-back leg open — the CCR still owes the report', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'READY_RETURN',
        workshopScopes: scopes({ ccrEmail: CALLER.email, completed: true }),
      }),
      CALLER,
    );
    expect(lock).toEqual({ locked: false });
  });

  it('still locks a COMPLETED job that passed through READY_RETURN', () => {
    const lock = deriveDetailingLock(
      row({
        status: 'COMPLETED',
        workshopScopes: scopes({ ccrEmail: CALLER.email, completed: true }),
      }),
      CALLER,
    );
    expect(lock.locked).toBe(true);
  });

  it('tolerates a corrupt workshop_scopes column', () => {
    expect(deriveDetailingLock(row({ workshopScopes: 'not json' }), CALLER)).toEqual({
      locked: false,
    });
  });
});

describe('getDetailingLock', () => {
  function poolReturning(rows: Record<string, unknown>[]) {
    return {
      request: vi.fn(() => {
        const c: Record<string, unknown> = {};
        c.input = vi.fn(() => c);
        c.query = vi.fn(async () => ({ recordset: rows }));
        return c;
      }),
    };
  }

  const USER = { id: 'mu-1', ...CALLER };

  beforeEach(() => {
    vi.clearAllMocks();
    m.findFirst.mockResolvedValue(null);
  });

  it('reports NOT_FOUND for a job that does not exist', async () => {
    m.getReadPool.mockResolvedValue(poolReturning([]));
    expect(await getDetailingLock('nope', USER)).toBe('NOT_FOUND');
  });

  it('leaves an open job with no report writable', async () => {
    m.getReadPool.mockResolvedValue(
      poolReturning([{ status: 'IN_PROGRESS', reopen_status: null, reopen_requested_at: null, workshop_scopes: null }]),
    );
    expect(await getDetailingLock('job-1', USER)).toEqual({ locked: false });
  });

  it('folds an existing report from this caller into the lock', async () => {
    m.getReadPool.mockResolvedValue(
      poolReturning([{ status: 'IN_PROGRESS', reopen_status: null, reopen_requested_at: null, workshop_scopes: null }]),
    );
    m.findFirst.mockResolvedValueOnce({ id: 'rep-1' });

    const lock = await getDetailingLock('job-1', USER);

    expect(lock).not.toBe('NOT_FOUND');
    expect(lock !== 'NOT_FOUND' && lock.locked).toBe(true);
    expect(m.findFirst).toHaveBeenCalledWith({
      where: { detailingJobId: 'job-1', mobileUserId: 'mu-1' },
      select: { id: true },
    });
  });
});
