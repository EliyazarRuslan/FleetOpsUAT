import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedQuery, Responder } from '@/test/sqlRecorder';

const m = vi.hoisted(() => ({ getReadPool: vi.fn() }));
vi.mock('@/lib/db', async () => {
  const { sqlTypesMock } = await import('@/test/sqlRecorder');
  return { getReadPool: m.getReadPool, sql: sqlTypesMock() };
});

import { makeRecordingPool, inputOf } from '@/test/sqlRecorder';
import { jobHref, searchJobs } from './jobs';

let queries: RecordedQuery[];
function withRows(responder: Responder) {
  const rec = makeRecordingPool(responder);
  queries = rec.queries;
  m.getReadPool.mockResolvedValue(rec.pool);
}
const isContains = (q: RecordedQuery) => q.text.includes('@contains');

const job = (id: string, rank: number, extra: Record<string, unknown> = {}) => ({
  id, detail_id: `CRSVC0000${id}`, vehicle_number: 'SBA1234X', company: 'ACME', status: 'PENDING',
  time_slot: '0930', job_date: '2026-10-30', match_rank: rank,
  // PII present on the row must never reach the hit.
  username: 'Jane Tan', contact_number: '91234567', address: '1 Secret Rd', user_email: 'jane@x.sg',
  ...extra,
});

afterEach(() => vi.clearAllMocks());

describe('searchJobs', () => {
  it('ranks exact ref (0) over exact plate (1) over ref prefix (2) over contains (3)', async () => {
    // The database orders by match_rank; the mock returns rows in SQL order.
    withRows((q) => (isContains(q) ? [job('4', 3)] : [job('1', 0), job('2', 1), job('3', 2)]));
    const res = await searchJobs('crsvc0000', 5);
    expect(res.hits.map((h) => [h.id, h.match])).toEqual([
      ['1', 'exact'], ['2', 'exact'], ['3', 'prefix'], ['4', 'contains'],
    ]);
    const a = queries[0].text;
    expect(a).toMatch(/ORDER BY b\.match_rank,\s*CASE WHEN j\.status IN \('COMPLETED','CANCELLED'\) THEN 1 ELSE 0 END/);
    expect(a).toMatch(/CASE WHEN detail_id = @ref THEN 0 ELSE 2 END/);
    expect(a).toMatch(/SELECT id, 1 FROM fc_detailing_jobs WHERE vehicle_number = @plate/);
  });

  it('strips a visit suffix and upper-cases the ref; plate matching is exact only', async () => {
    withRows(() => []);
    await searchJobs('crsvc00184-03', 5);
    const a = queries[0];
    expect(inputOf(a, 'ref')?.value).toBe('CRSVC00184');
    expect(inputOf(a, 'refPrefix')?.value).toBe('CRSVC00184%');
    expect(inputOf(a, 'jobRef')).toEqual({ name: 'jobRef', type: { type: 'VarChar', length: 20 }, value: 'CRSVC00184' });
    expect(inputOf(a, 'refFits')?.value).toBe(1);
    expect(a.text).not.toMatch(/vehicle_number LIKE/);
  });

  it.each([
    ['cr', 0], ['CRS', 0], ['crsr', 1], ['CRSV', 1], ['CRSR0', 1], ['crbd1', 1], ['12', 0], ['P123', 1],
  ])('gates the ref/Pitstop prefix branches for %s (refPrefixOn=%i)', async (term, on) => {
    withRows(() => []);
    await searchJobs(term as string, 5);
    const a = queries[0];
    expect(inputOf(a, 'refPrefixOn')).toEqual({ name: 'refPrefixOn', type: 'Bit', value: on });
    expect(a.text).toMatch(/WHERE \(@refPrefixOn = 1 AND detail_id LIKE @refPrefix\) OR detail_id = @ref\b/);
    expect(a.text).toMatch(/WHERE \(@refPrefixOn = 1 AND pitstop_order_id LIKE @refPrefix\) OR pitstop_order_id = @ref\b/);
    // A short generic term never falls through to a %contains% scan either.
    if (!on) expect(queries.some(isContains)).toBe(false);
  });

  it('a short exact Pitstop number still matches with the prefix gate off', async () => {
    // Emulate SQL Server over one job whose Pitstop order no. is "123".
    const PITSTOP = '123';
    const JOB = job('p1', 0, { detail_id: 'CRSVC00777', pitstop_order_id: PITSTOP });
    withRows((q) => {
      if (q.text.includes('@contains')) return [];
      const ref = inputOf(q, 'ref')?.value;
      const on = inputOf(q, 'refPrefixOn')?.value === 1;
      const prefix = String(inputOf(q, 'refPrefix')?.value).replace(/%$/, '');
      const pitstopBranch = /\(@refPrefixOn = 1 AND pitstop_order_id LIKE @refPrefix\) OR pitstop_order_id = @ref\b/.test(q.text);
      const hit = pitstopBranch && ((on && PITSTOP.startsWith(prefix)) || PITSTOP === ref);
      return hit ? [JOB] : [];
    });
    const res = await searchJobs('123', 5);
    expect(inputOf(queries[0], 'refPrefixOn')?.value).toBe(0);
    expect(res.hits.map((h) => [h.id, h.match])).toEqual([['p1', 'exact']]);
    // A 2-char non-matching prefix of it does not.
    queries.length = 0;
    expect((await searchJobs('12', 5)).hits).toEqual([]);
  });

  it('"cr" runs no prefix branch: only the exact token and exact plate branches can match', async () => {
    withRows(() => []);
    await searchJobs('cr', 5);
    expect(queries).toHaveLength(1);
    expect(inputOf(queries[0], 'refPrefixOn')?.value).toBe(0);
  });

  it('runner-token branch only resolves detailing tokens', async () => {
    withRows(() => []);
    await searchJobs('CRSVC00001', 5);
    expect(queries[0].text).toMatch(/FROM fc_runner_tokens\s+WHERE @refFits = 1 AND job_type = 'DETAILING' AND job_ref = @jobRef/);
  });

  it('disables the runner-token branch when the ref cannot fit VARCHAR(20)', async () => {
    withRows(() => []);
    await searchJobs('A'.repeat(30), 5);
    expect(inputOf(queries[0], 'refFits')?.value).toBe(0);
  });

  it('maps an allowlisted projection with status, slot label and deep link', async () => {
    withRows((q) => (isContains(q) ? [] : [job('j1', 0, { status: 'COMPLETED' })]));
    const [hit] = (await searchJobs('CRSVC0000j1', 5)).hits;
    expect(hit).toEqual({
      entity: 'job', id: 'j1', primary: 'CRSVC0000j1',
      secondary: ['SBA1234X', '30 Oct 2026 · 0930 - 1000', 'ACME'],
      status: { label: 'Completed', tone: 'success' },
      href: '/command-center?date=2026-10-30&job=j1',
      match: 'exact',
    });
    expect(JSON.stringify(hit)).not.toMatch(/Jane|91234567|Secret|jane@/);
    expect(queries[0].text).not.toMatch(/username|contact_number|address|user_email|remarks/);
  });

  it('falls back to the plate when a job has no ref', async () => {
    withRows((q) => (isContains(q) ? [] : [job('j2', 1, { detail_id: null })]));
    expect((await searchJobs('SBA1234X', 5)).hits[0].primary).toBe('SBA1234X');
  });

  it('skips the contains phase for 2 chars and when phase A filled take + 1', async () => {
    withRows(() => []);
    await searchJobs('CR', 5);
    expect(queries.some(isContains)).toBe(false);

    withRows(() => [job('1', 2), job('2', 2), job('3', 2)]);
    const res = await searchJobs('CRS', 2);
    expect(queries.some(isContains)).toBe(false);
    expect(res.truncated).toBe(true);
    expect(res.hits).toHaveLength(2);
  });

  it('runs the contains phase excluding found ids by parameter', async () => {
    withRows((q) => (isContains(q) ? [] : [job('id-1', 0)]));
    await searchJobs('CRSVC', 5);
    const b = queries.find(isContains)!;
    expect(b.text).toMatch(/j\.id NOT IN \(@ex0\)/);
    expect(inputOf(b, 'ex0')?.value).toBe('id-1');
    expect(inputOf(b, 'contains')?.value).toBe('%CRSVC%');
    expect(inputOf(b, 'take')).toEqual({ name: 'take', type: 'Int', value: 5 });
  });

  it('binds every value; the SQL never contains user text', async () => {
    withRows(() => []);
    await searchJobs("x'; DROP TABLE fc_detailing_jobs--", 5);
    for (const q of queries) {
      expect(q.text).not.toMatch(/DROP|x'/i);
      expect(q.text).toContain('TOP (@take)');
      expect(inputOf(q, 'take')?.type).toBe('Int');
    }
  });

  it('propagates a query failure (the route reports it in failed[])', async () => {
    withRows(() => { throw new Error('timeout'); });
    await expect(searchJobs('CRSVC', 5)).rejects.toThrow('timeout');
  });
});

describe('jobHref', () => {
  it('builds with URLSearchParams and drops an invalid date', () => {
    expect(jobHref('a&b', '2026-01-02')).toBe('/command-center?date=2026-01-02&job=a%26b');
    expect(jobHref('a', 'garbage')).toBe('/command-center?job=a');
  });
});
