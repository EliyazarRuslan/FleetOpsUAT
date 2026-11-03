// Accident timestamps are stored as Singapore wall time (project convention:
// SGT wall time, useUTC:false, GETDATE() writes). A JS Date bound straight to
// DATETIME2 is written in the PROCESS's local time, so a server running in UTC
// would store accident_at eight hours early. These helpers pin the conversion:
// bind the SGT wall-clock text and CONVERT it in SQL.

/** Singapore is a fixed UTC+08:00 (no DST since 1982). */
const SG_OFFSET_MS = 8 * 60 * 60 * 1000;

/** `yyyy-MM-ddTHH:mm:ss.SSS` — the instant as Singapore wall time (style 126 text). */
export function sgWallTime(value: Date): string {
  return new Date(value.getTime() + SG_OFFSET_MS).toISOString().slice(0, 23);
}

/** SQL for a parameter bound with sgWallTime(): `CONVERT(DATETIME2, @name, 126)`. */
export const sgWallSql = (param: string): string => `CONVERT(DATETIME2, @${param}, 126)`;

/** The DB clock (GETDATE(), SGT wall time) as style-126 text — select it as `now`. */
export const DB_NOW_SQL = 'SELECT CONVERT(varchar(23), GETDATE(), 126) AS now';

/** DB-clock text → an ISO instant with the explicit Singapore offset. */
export const sgIsoFromWall = (wall: string): string => `${wall}+08:00`;
