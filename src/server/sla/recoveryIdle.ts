/**
 * Recovery-idle minutes from breakdown_cases.reported_at.
 *
 * Two writers, two clocks, one datetime2 column (no offset):
 *   - Prisma `@default(now())` stores UTC
 *   - raw `GETDATE()` inserts store Singapore wall time (UTC+8)
 *
 * A SGT write younger than 8h is still ahead of SYSUTCDATETIME(), so we
 * compare it to GETDATE(). Everything else (Prisma UTC, or an SGT write
 * older than 8h) is compared to SYSUTCDATETIME().
 *
 * That is why a job opened this morning used to show ~480 extra minutes:
 * UTC 01:13 vs GETDATE() 09:15 SGT.
 */

export const RECOVERY_IDLE_MINUTES_SQL = `
  CASE
    WHEN bc.reported_at > SYSUTCDATETIME()
      THEN DATEDIFF(MINUTE, bc.reported_at, GETDATE())
    ELSE DATEDIFF(MINUTE, bc.reported_at, SYSUTCDATETIME())
  END
`;

/** JS mirror of RECOVERY_IDLE_MINUTES_SQL using naive clock-face millis. */
export function recoveryIdleMinutes(
  reportedAtMs: number,
  utcNowMs: number,
  sgtNowMs: number,
): number {
  if (reportedAtMs > utcNowMs) {
    return Math.floor((sgtNowMs - reportedAtMs) / 60_000);
  }
  return Math.floor((utcNowMs - reportedAtMs) / 60_000);
}
