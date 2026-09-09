/**
 * Brute-force lockout policy for password logins (users table).
 *
 * Consecutive failures → temporary lock with escalating backoff, then a
 * permanent lock only an admin can clear. Pure; the login route persists
 * users.failed_login_count / users.locked_until and compares in SQL against
 * GETDATE() so the app never reasons about SQL Server wall time.
 *
 *   failures 1–4   no lock
 *   failures 5–7   1 minute
 *   failures 8–9   5 minutes
 *   failures 10–14 30 minutes
 *   failures 15+   permanent (locked_until = 9999-12-31, see PERMANENT_LOCK_SQL)
 */

/** Literal the login route writes for a permanent lock. Year 9999 is the sentinel. */
export const PERMANENT_LOCK_SQL = '9999-12-31';
const PERMANENT_LOCK_YEAR = 9999;
const PERMANENT_AFTER = 15;

export interface LockoutStep {
  failedCount: number;
  /** Temporary lock length in seconds; 0 when no new lock applies. */
  lockSeconds: number;
  permanent: boolean;
}

export function lockoutAfterFailure(previousFailedCount: number): LockoutStep {
  const prior = Number.isFinite(previousFailedCount) ? Math.max(0, previousFailedCount) : 0;
  const failedCount = prior + 1;
  if (failedCount >= PERMANENT_AFTER) return { failedCount, lockSeconds: 0, permanent: true };
  const lockSeconds =
    failedCount >= 10 ? 30 * 60 : failedCount >= 8 ? 5 * 60 : failedCount >= 5 ? 60 : 0;
  return { failedCount, lockSeconds, permanent: false };
}

export type LockState = 'none' | 'temporary' | 'permanent';

/** Display-side classification of users.locked_until (server is the enforcer). */
export function lockState(lockedUntil: Date | string | null | undefined, now: Date = new Date()): LockState {
  if (!lockedUntil) return 'none';
  const until = lockedUntil instanceof Date ? lockedUntil : new Date(lockedUntil);
  if (Number.isNaN(until.getTime())) return 'none';
  if (until.getFullYear() >= PERMANENT_LOCK_YEAR) return 'permanent';
  return until.getTime() > now.getTime() ? 'temporary' : 'none';
}
