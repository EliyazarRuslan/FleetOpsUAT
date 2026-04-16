/**
 * Platform DB helper — wraps getReadPool from db.ts so ported code
 * that imports `getPlatformPool` works without changes.
 */
import { getReadPool, sql } from './db';

export const getPlatformPool = getReadPool;
export { sql };
