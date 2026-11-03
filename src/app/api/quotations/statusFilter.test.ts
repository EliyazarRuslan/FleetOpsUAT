import { describe, expect, it } from 'vitest';
import { PENDING_APPROVAL, quotationStatusClause } from './statusFilter';

describe('quotationStatusClause', () => {
  it('adds nothing without a status', () => {
    expect(quotationStatusClause('')).toEqual({ sql: '', param: null });
  });
  it('matches one stored status through a parameter', () => {
    expect(quotationStatusClause('approved')).toEqual({ sql: ' AND q.status = @status', param: 'approved' });
  });
  it('expands "pending approval" to every awaiting-decision status, with no user text in the SQL', () => {
    const clause = quotationStatusClause(PENDING_APPROVAL);
    expect(clause.param).toBeNull();
    expect(clause.sql).toBe(" AND LOWER(q.status) IN ('draft', 'sent', 'pending')");
  });
});
