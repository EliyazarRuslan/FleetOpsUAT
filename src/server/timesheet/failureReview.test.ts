import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ getPool: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool, sql: { NVarChar: () => 'NVarChar' } }));

import { markFailureReviewed } from './failureReview';

function pool(rows: unknown[]) {
  const sent: { q: string; inputs: Record<string, unknown> }[] = [];
  return {
    sent,
    request: () => {
      const inputs: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.input = (n: string, _t: unknown, v: unknown) => { inputs[n] = v; return c; };
      c.query = async (q: string) => { sent.push({ q, inputs }); return { recordset: rows }; };
      return c;
    },
  };
}

describe('markFailureReviewed', () => {
  it('reviews an unreviewed failed row of that employee only', async () => {
    const p = pool([{ id: 'drfail_1', day: '2026-09-24' }]);
    m.getPool.mockResolvedValue(p);
    expect(await markFailureReviewed('drfail_1', ' CCR@GB.com ', 'Alice Tan')).toEqual({ reportId: 'drfail_1', date: '2026-09-24' });
    expect(p.sent[0].inputs).toMatchObject({ id: 'drfail_1', email: 'ccr@gb.com', by: 'Alice Tan' });
    expect(p.sent[0].q).toMatch(/failed_at IS NOT NULL AND dr\.failure_reviewed_at IS NULL/);
    expect(p.sent[0].q).toMatch(/LOWER\(u\.email\) = @email/);
  });

  it('is null when there is nothing to review', async () => {
    m.getPool.mockResolvedValue(pool([]));
    expect(await markFailureReviewed('x', 'ccr@gb.com', 'Alice')).toBeNull();
  });
});
