import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getJobStatement: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/server/jobStatement', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/jobStatement')>();
  return {
    ...actual,
    getJobStatement: m.getJobStatement,
  };
});

import { GET } from './route';

const user = { id: 'mu-1', email: 'ccr@example.com' };
const emptyStatement = {
  rows: [],
  totals: { jobs: 0, tripAllowance: 0, majorClaims: 0, expenses: 0 },
};

function req(query: string) {
  return new NextRequest(`http://localhost/api/mobile/job-statement${query}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue(user);
  m.getJobStatement.mockResolvedValue(emptyStatement);
});

describe('GET /api/mobile/job-statement', () => {
  it('rejects unauthenticated calls', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    const res = await GET(req(''));
    expect(res.status).toBe(401);
  });

  it('serves a month statement scoped to the caller', async () => {
    const res = await GET(req('?month=2026-08'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.month).toBe('2026-08');
    expect(m.getJobStatement).toHaveBeenCalledWith({
      month: '2026-08',
      mobileUser: user,
    });
  });

  it('serves a from/to range statement', async () => {
    const res = await GET(req('?from=2026-08-10&to=2026-08-16'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.from).toBe('2026-08-10');
    expect(json.data.to).toBe('2026-08-16');
    expect(m.getJobStatement).toHaveBeenCalledWith({
      from: '2026-08-10',
      to: '2026-08-16',
      mobileUser: user,
    });
  });

  it.each([
    ['?from=2026-08-10', 'missing to'],
    ['?from=2026-08-16&to=2026-08-10', 'reversed'],
    ['?from=2026-02-30&to=2026-03-01', 'impossible date'],
    ['?from=2026-01-01&to=2026-12-31', 'over the range cap'],
  ])('rejects %s (%s) with 400', async (query) => {
    const res = await GET(req(query));
    expect(res.status).toBe(400);
    expect(m.getJobStatement).not.toHaveBeenCalled();
  });

  it('rejects a malformed month with 400', async () => {
    const res = await GET(req('?month=2026-13'));
    expect(res.status).toBe(400);
    expect(m.getJobStatement).not.toHaveBeenCalled();
  });
});
