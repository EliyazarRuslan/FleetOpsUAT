import { describe, expect, it } from 'vitest';
import { isCallerAssigned, callerJobAccess, type AssignmentRow } from './jobAssignment';

const row = (over: Partial<AssignmentRow> = {}): AssignmentRow => ({
  workshop_scopes: null, pick_up_by: null, attended_by: null, completed_by: null, ...over,
});
const ravi = { email: 'Ravi@x.com', fullName: 'Ravi Kumar' };

describe('isCallerAssigned', () => {
  it('matches a pair stamped with the caller email (case-insensitive)', () => {
    expect(isCallerAssigned(row({ workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'D', ccrEmail: 'ravi@x.com' }]) }), ravi)).toBe(true);
  });

  it('does not match another CCR email even if the name matches', () => {
    expect(isCallerAssigned(row({ workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'D', ccr: 'Ravi Kumar', ccrEmail: 'tan@x.com' }]) }), ravi)).toBe(false);
  });

  it('matches pick up / attended / completed by name', () => {
    expect(isCallerAssigned(row({ pick_up_by: 'ravi kumar' }), ravi)).toBe(true);
    expect(isCallerAssigned(row({ attended_by: 'Tan, Ravi Kumar' }), ravi)).toBe(true);
    expect(isCallerAssigned(row({ completed_by: 'Ravi Kumar' }), ravi)).toBe(true);
  });

  it('rejects an unrelated job and a nameless caller', () => {
    expect(isCallerAssigned(row({ pick_up_by: 'Tan' }), ravi)).toBe(false);
    expect(isCallerAssigned(row({ pick_up_by: '' }), { email: 'x@y.z', fullName: '' })).toBe(false);
  });
});

describe('callerJobAccess', () => {
  const pool = (rows: AssignmentRow[]) => ({
    request: () => ({ input() { return this; }, query: async () => ({ recordset: rows }) }),
  }) as never;

  it('reports NOT_FOUND / NOT_ASSIGNED / OK', async () => {
    expect(await callerJobAccess(pool([]), 'j', ravi)).toBe('NOT_FOUND');
    expect(await callerJobAccess(pool([row()]), 'j', ravi)).toBe('NOT_ASSIGNED');
    expect(await callerJobAccess(pool([row({ pick_up_by: 'Ravi Kumar' })]), 'j', ravi)).toBe('OK');
  });
});
