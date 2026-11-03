import { describe, expect, it } from 'vitest';
import { callerJobAccess } from './jobAssignment';
import type { JobAccessRow } from './jobAccessRule';

const row = (over: Partial<JobAccessRow> = {}): JobAccessRow => ({
  workshop_scopes: null, pick_up_by: null, attended_by: null, completed_by: null, caller_dispatched: 0, ...over,
});
const ravi = { id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' };

function pool(rows: JobAccessRow[]) {
  const calls: { sql: string; inputs: Record<string, unknown> }[] = [];
  const p = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return req; },
        query: async (q: string) => { calls.push({ sql: q, inputs }); return { recordset: rows }; },
      };
      return req;
    },
  };
  return { pool: p as never, calls };
}

describe('callerJobAccess', () => {
  it('reports NOT_FOUND / NOT_ASSIGNED / OK', async () => {
    expect(await callerJobAccess(pool([]).pool, 'j', ravi)).toBe('NOT_FOUND');
    expect(await callerJobAccess(pool([row({ pick_up_by: 'Tan' })]).pool, 'j', ravi)).toBe('NOT_ASSIGNED');
    expect(await callerJobAccess(pool([row({ pick_up_by: 'Ravi Kumar' })]).pool, 'j', ravi)).toBe('OK');
    expect(await callerJobAccess(pool([row({ caller_dispatched: 1 })]).pool, 'j', ravi)).toBe('OK');
  });

  it('runs one parameterised query with the caller bound', async () => {
    const { pool: p, calls } = pool([row()]);
    await callerJobAccess(p, 'job-7', ravi);
    expect(calls).toHaveLength(1);
    expect(calls[0].inputs).toEqual({ jobAccessMe: 'mu-1', id: 'job-7' });
  });
});
