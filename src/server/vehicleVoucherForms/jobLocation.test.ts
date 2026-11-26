import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), input: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({ request: () => ({ input: (...a: unknown[]) => { m.input(...a); return { query: m.query }; } }) })),
  sql: { NVarChar: () => 'nvarchar' },
}));

import { jobLocationFor, jobLocationOf } from './jobLocation';

const pairs = (list: Array<Record<string, unknown>>) => JSON.stringify(list);

beforeEach(() => vi.clearAllMocks());

describe('jobLocationOf', () => {
  it('takes the job address, tidied', () => {
    expect(jobLocationOf('  Blk 1  Toa Payoh\n Lor 1 ', pairs([{ workshop: 'Ubi', scope: 'Servicing' }]))).toBe('Blk 1 Toa Payoh Lor 1');
  });

  it('no address: the workshop of the first visit', () => {
    const scopes = pairs([
      { workshop: 'Kaki Bukit', scope: 'Returning of Vehicle', seq: 2 },
      { workshop: '', scope: 'Servicing', seq: 0 },
      { workshop: 'Ubi Workshop', scope: 'Servicing', seq: 1 },
    ]);
    expect(jobLocationOf(null, scopes)).toBe('Ubi Workshop');
    expect(jobLocationOf('  ', scopes)).toBe('Ubi Workshop');
  });

  it('neither: null (the PDF falls back to GPS)', () => {
    expect(jobLocationOf(null, null)).toBeNull();
    expect(jobLocationOf('', pairs([{ workshop: ' ', scope: 'Servicing' }]))).toBeNull();
    expect(jobLocationOf(null, 'not json')).toBeNull();
  });
});

describe('jobLocationFor', () => {
  it('reads the job row by id', async () => {
    m.query.mockResolvedValueOnce({ recordset: [{ address: 'Blk 1', workshop_scopes: null }] });
    expect(await jobLocationFor('job-7')).toBe('Blk 1');
    expect(m.input).toHaveBeenCalledWith('id', 'nvarchar', 'job-7');
  });

  it('no job, a missing row or a failed read: null, never a failure', async () => {
    expect(await jobLocationFor(null)).toBeNull();
    expect(m.query).not.toHaveBeenCalled();
    m.query.mockResolvedValueOnce({ recordset: [] });
    expect(await jobLocationFor('gone')).toBeNull();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.query.mockRejectedValueOnce(new Error('down'));
    expect(await jobLocationFor('job-7')).toBeNull();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
