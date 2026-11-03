/**
 * GET /api/quotations ?status= filter. `pending_approval` is a virtual status:
 * every quotation still awaiting a decision (draft, sent, and the legacy
 * 'pending' spelling the summary strip also counts). Any other value matches
 * the stored status exactly, through a bound parameter.
 */
export const PENDING_APPROVAL = 'pending_approval';

/** Awaiting-decision statuses — constants, never user input. */
const AWAITING = ['draft', 'sent', 'pending'] as const;

export interface StatusClause {
  /** Appended to the WHERE clause ('' when unfiltered). */
  sql: string;
  /** Value for `@status`, or null when the clause binds nothing. */
  param: string | null;
}

export function quotationStatusClause(status: string): StatusClause {
  if (!status) return { sql: '', param: null };
  if (status === PENDING_APPROVAL) {
    return { sql: ` AND LOWER(q.status) IN (${AWAITING.map((s) => `'${s}'`).join(', ')})`, param: null };
  }
  return { sql: ' AND q.status = @status', param: status };
}
