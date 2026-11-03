import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  results: [] as unknown[][],
  queries: [] as string[],
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({
    request: () => {
      const ctx = {
        input: () => ctx,
        query: async (text: string) => {
          m.queries.push(text);
          return { recordset: m.results.shift() ?? [] };
        },
      };
      return ctx;
    },
  })),
  sql: { NVarChar: () => 'NVarChar' },
}));

import { GET } from './route';

const hop = { event_id: 7, source_vehicle: 'SGA1A', pool_vehicle: 'SGZ9Z', assigned_at: new Date('2026-10-01T00:00:00Z'), assigned_by: 'cce@gbcr.sg', released_at: null };

beforeEach(() => {
  m.getUserFromRequest.mockResolvedValue({ id: 1 });
  m.results = [];
  m.queries = [];
});

describe('GET /api/fleet/replacements/history', () => {
  it('matches only the original vehicle / customer by default', async () => {
    m.results = [[]];
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/history?q=SGZ9Z'));
    const json = await res.json();
    expect(json.data.chains).toEqual([]);
    expect(m.queries).toHaveLength(1);
  });

  it('with match=both finds the chain a replacement plate belongs to', async () => {
    m.results = [[], [{ vehicle_no: 'SGA1A', model: 'Corolla', customer_name: 'ACME' }], [hop]];
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/history?q=SGZ9Z&match=both'));
    const json = await res.json();
    expect(m.queries[1]).toContain('covering_vehicle LIKE @q');
    expect(json.data.chains).toHaveLength(1);
    expect(json.data.chains[0]).toMatchObject({ sourceVehicle: 'SGA1A', customer: 'ACME' });
    expect(json.data.chains[0].replacements[0]).toMatchObject({ poolVehicle: 'SGZ9Z', isActive: true });
  });

  it('does not repeat an original already matched directly', async () => {
    m.results = [[{ vehicle_no: 'SGA1A', model: null, customer_name: null }], [{ vehicle_no: 'SGA1A', model: null, customer_name: null }], [hop]];
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/history?q=SGA&match=both'));
    const json = await res.json();
    expect(json.data.chains).toHaveLength(1);
  });
});
