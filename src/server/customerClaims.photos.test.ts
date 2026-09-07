import { describe, it, expect, vi, beforeEach } from 'vitest';

interface RecordedQuery {
  text: string;
  inputs: Record<string, unknown>;
}

const m = vi.hoisted(() => ({
  queries: [] as RecordedQuery[],
  query: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  const makeRequest = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input(name: string, _type: unknown, value: unknown) {
        inputs[name] = value;
        return req;
      },
      query(text: string) {
        m.queries.push({ text, inputs });
        return m.query(text, inputs);
      },
    };
    return req;
  };
  const pool = { request: makeRequest };
  return {
    getPool: vi.fn(async () => pool),
    getReadPool: vi.fn(async () => pool),
    sql: { NVarChar: (n: number) => ({ type: 'NVarChar', n }) },
  };
});
vi.mock('@/server/customerCharges', () => ({ insertCharge: vi.fn() }));

import { attachClaimPhotos } from './customerClaims';

beforeEach(() => {
  vi.clearAllMocks();
  m.queries.length = 0;
  m.query.mockResolvedValue({ recordset: [], rowsAffected: [1] });
});

describe('attachClaimPhotos', () => {
  it('rejects a url outside /uploads/', async () => {
    await expect(attachClaimPhotos('CLM-1', ['https://evil.example/x.jpg'])).rejects.toThrow(
      /uploads/,
    );
    expect(m.queries).toHaveLength(0);
  });

  it('guards the insert with a NOT EXISTS on claim_id + url', async () => {
    await attachClaimPhotos('CLM-1', ['/uploads/claim-photos/CLM-1/a.jpg']);

    expect(m.queries).toHaveLength(1);
    expect(m.queries[0].text).toMatch(/INSERT INTO fc_customer_claim_photos/i);
    expect(m.queries[0].text).toMatch(/WHERE NOT EXISTS/i);
    expect(m.queries[0].inputs).toMatchObject({
      claim_id: 'CLM-1',
      url: '/uploads/claim-photos/CLM-1/a.jpg',
    });
  });

  it('reports how many rows it actually inserted', async () => {
    m.query
      .mockResolvedValueOnce({ recordset: [], rowsAffected: [1] })
      .mockResolvedValueOnce({ recordset: [], rowsAffected: [0] });

    const inserted = await attachClaimPhotos('CLM-1', [
      '/uploads/claim-photos/CLM-1/a.jpg',
      '/uploads/claim-photos/CLM-1/b.jpg',
    ]);

    expect(inserted).toBe(1);
  });

  it('is a no-op for an empty list', async () => {
    expect(await attachClaimPhotos('CLM-1', [])).toBe(0);
    expect(m.queries).toHaveLength(0);
  });
});
