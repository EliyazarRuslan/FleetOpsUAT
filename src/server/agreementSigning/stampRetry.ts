/** When a signing request should retry stamping a signed agreement. Pure: no I/O. */
import { STUCK_PENDING_MS } from '@/lib/agreementSigning/stampTiming';
import type { SigningRow } from './types';

const FAILED_RETRY_MS = 30_000;

/**
 * A background retry is due: a failed stamp not touched for 30 s, or a pending one
 * left behind for a minute (the process stopped after answering the sign). The
 * cool-down keeps a polling phone from re-stamping a broken PDF on every request.
 */
export function stampRetryDue(
  row: Pick<SigningRow, 'status' | 'stampStatus' | 'updatedAt'>, now = Date.now(),
): boolean {
  if (row.status !== 'signed') return false;
  const idle = now - new Date(row.updatedAt).getTime();
  if (row.stampStatus === 'failed') return idle >= FAILED_RETRY_MS;
  return row.stampStatus === 'pending' && idle >= STUCK_PENDING_MS;
}
