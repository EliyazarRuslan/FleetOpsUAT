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

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * `breakdown_cases.reported_at` is a datetime2 with no offset. Prisma
 * `now()` writes a UTC clock face; `GETDATE()` writes Singapore wall time.
 * The driver (`useUTC: false`) surfaces that clock face as local components.
 *
 * A face still ahead of real UTC is Singapore wall time and is shifted back
 * 8 hours. Anything else is already a UTC face. A job reported just now
 * otherwise reads as 8 hours old on the phone.
 */
export function sqlWallClockToInstant(value: Date, nowMs: number = Date.now()): Date {
  const clockAsUtc = Date.UTC(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
    value.getHours(),
    value.getMinutes(),
    value.getSeconds(),
    value.getMilliseconds(),
  );
  const instant = clockAsUtc > nowMs ? clockAsUtc - SGT_OFFSET_MS : clockAsUtc;
  return new Date(instant);
}

/** ISO instant for a reported_at value read from SQL. Strings are left as parsed. */
export function reportedAtIso(value: Date | string | null | undefined, nowMs?: number): string {
  const now = nowMs ?? Date.now();
  if (value == null) return new Date(now).toISOString();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date(now).toISOString();
  return (value instanceof Date ? sqlWallClockToInstant(date, now) : date).toISOString();
}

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
