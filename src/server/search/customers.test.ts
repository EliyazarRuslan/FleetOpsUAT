import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedQuery, Responder } from '@/test/sqlRecorder';

const m = vi.hoisted(() => ({ getReadPool: vi.fn() }));
vi.mock('@/lib/db', async () => {
  const { sqlTypesMock } = await import('@/test/sqlRecorder');
  return { getReadPool: m.getReadPool, sql: sqlTypesMock() };
});

import { makeRecordingPool, inputOf } from '@/test/sqlRecorder';
import { searchCustomers } from './customers';

let queries: RecordedQuery[];
function withRows(responder: Responder) {
  const rec = makeRecordingPool(responder);
  queries = rec.queries;
  m.getReadPool.mockResolvedValue(rec.pool);
}
const isContains = (q: RecordedQuery) => q.text.includes('@contains');

const cust = (code: string | null, name: string, rank: number, count = 2) => ({
  customer_code: code, customer_name: name, agreement_count: count, match_rank: rank,
  phone: '61234567', email: 'ap@acme.sg', address: '9 Hidden Ave', salesman: 'Bob',
});

afterEach(() => vi.clearAllMocks());

describe('searchCustomers', () => {
  it('ranks code exact, name exact, code prefix, name prefix, then contains', async () => {
    withRows((q) => (isContains(q)
      ? [cust('C5', 'The ACME Group', 4)]
      : [cust('ACME', 'Acme One', 0), cust('C2', 'Acme', 1), cust('ACME2', 'Zed', 2), cust('C4', 'Acme Two', 3)]));
    const res = await searchCustomers('acme', 8);
    expect(res.hits.map((h) => [h.id, h.match])).toEqual([
      ['ACME', 'exact'], ['C2', 'exact'], ['ACME2', 'prefix'], ['C4', 'prefix'], ['C5', 'contains'],
    ]);
    expect(queries[0].text).toMatch(/ORDER BY match_rank, c\.customer_name/);
  });

  it('upper-cases the code term, keeps the name term as typed', async () => {
    withRows(() => []);
    await searchCustomers('acme', 5);
    expect(inputOf(queries[0], 'codeExact')?.value).toBe('ACME');
    expect(inputOf(queries[0], 'namePrefix')?.value).toBe('acme%');
    expect(inputOf(queries[0], 'namePrefix')?.type).toEqual({ type: 'VarChar', length: 200 });
  });

  it('projects name, code and agreement count only — never PII', async () => {
    withRows((q) => (isContains(q) ? [] : [cust('ACME', 'Acme Pte Ltd', 0, 1)]));
    const [hit] = (await searchCustomers('ACME', 5)).hits;
    expect(hit).toEqual({
      entity: 'customer', id: 'ACME', primary: 'Acme Pte Ltd', secondary: ['ACME', '1 agreement'],
      href: '/customers?code=ACME', match: 'exact',
    });
    expect(JSON.stringify(hit)).not.toMatch(/61234567|ap@acme|Hidden|Bob/);
    for (const q of queries) expect(q.text).not.toMatch(/phone|email|address|salesman|agreements\b/);
  });

  it('drops rows with a null or blank code', async () => {
    withRows((q) => (isContains(q) ? [cust('  ', 'Blank', 4)] : [cust(null, 'Orphan', 1), cust('OK1', 'Ok', 2)]));
    const res = await searchCustomers('orp', 5);
    expect(res.hits.map((h) => h.id)).toEqual(['OK1']);
    expect(queries[0].text).toMatch(/c\.customer_code IS NOT NULL AND c\.customer_code <> ''/);
  });

  it('contains phase: not at 2 chars, not when phase A filled take + 1, else excludes by parameter', async () => {
    withRows(() => []);
    await searchCustomers('ac', 5);
    expect(queries.some(isContains)).toBe(false);

    withRows(() => [cust('A1', 'a', 2), cust('A2', 'b', 2)]);
    const full = await searchCustomers('acm', 1);
    expect(queries.some(isContains)).toBe(false);
    expect(full.truncated).toBe(true);

    withRows((q) => (isContains(q) ? [] : [cust('A1', 'Acme', 2)]));
    await searchCustomers('acm', 5);
    const b = queries.find(isContains)!;
    expect(b.text).toMatch(/c\.customer_code NOT IN \(@ex0\)/);
    expect(inputOf(b, 'ex0')?.value).toBe('A1');
    expect(inputOf(b, 'contains')?.value).toBe('%acm%');
    expect(inputOf(b, 'take')?.value).toBe(5);
  });

  it('binds a non-ASCII name as NVarChar and keeps user text out of the SQL', async () => {
    withRows(() => []);
    await searchCustomers('金辉 Pte', 5);
    expect(inputOf(queries[0], 'nameExact')?.type).toEqual({ type: 'NVarChar', length: 200 });
    await searchCustomers("x'; DROP TABLE fc_customers--", 5);
    for (const q of queries) {
      expect(q.text).not.toMatch(/DROP|金辉|x'/);
      expect(inputOf(q, 'take')?.type).toBe('Int');
    }
  });
});
