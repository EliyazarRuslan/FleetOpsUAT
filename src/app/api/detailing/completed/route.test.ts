import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ has: vi.fn(), queries: [] as string[] }));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 401; } }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: vi.fn(async () => undefined) }));
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: m.has }));
vi.mock('@/lib/db', () => {
  const req = () => {
    const r = {
      input: () => r,
      query: async (text: string) => { m.queries.push(text); return { recordset: [] }; },
    };
    return r;
  };
  return {
    getReadPool: vi.fn(async () => ({ request: req })),
    sql: { VarChar: () => 'VarChar', Int: 'Int' },
  };
});

import { GET } from './route';

const call = (qs: string) => GET(new NextRequest(`http://x/api/detailing/completed${qs}`));

beforeEach(() => { m.queries.length = 0; m.has.mockReset(); });

describe('GET /api/detailing/completed b2b', () => {
  it('adds a parameter-free EXISTS on the ledger when b2b=1 and the table exists', async () => {
    m.has.mockResolvedValue(true);
    await call('?b2b=1');
    expect(m.queries.every((q) => /EXISTS \(SELECT 1 FROM fc_back_to_back b2b WHERE b2b\.source_job_id = j\.id OR b2b\.b_job_id = j\.id\)/.test(q))).toBe(true);
    expect(m.queries.length).toBe(2);
  });

  it('ignores b2b when the table is missing', async () => {
    m.has.mockResolvedValue(false);
    await call('?b2b=1');
    expect(m.queries.some((q) => q.includes('fc_back_to_back'))).toBe(false);
  });

  it('does not touch the ledger without the param', async () => {
    await call('');
    expect(m.has).not.toHaveBeenCalled();
    expect(m.queries.some((q) => q.includes('fc_back_to_back'))).toBe(false);
  });
});
