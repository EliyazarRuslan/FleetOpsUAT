import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  query: vi.fn(),
  inputs: [] as Array<[string, unknown]>,
  getPool: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  const req = {
    input(name: string, _type: unknown, value: unknown) {
      m.inputs.push([name, value]);
      return req;
    },
    query: m.query,
  };
  return {
    getPool: m.getPool.mockResolvedValue({ request: () => req }),
    sql: { VarChar: (n: number) => ({ n }), NVarChar: (n: number) => ({ n }), Int: 'Int' },
  };
});

import { recordLoginEvent, loginContext } from './login-events';

beforeEach(() => {
  m.inputs.length = 0;
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
});

describe('loginContext', () => {
  it('captures ip (rightmost XFF), host (X-Forwarded-Host first) and a capped user-agent', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.9, 10.88.0.5',
      'x-forwarded-host': 'fleetops-m.goldbell.com.sg',
      host: 'localhost:4010',
      'user-agent': 'x'.repeat(600),
    });
    const ctx = loginContext({ headers });
    expect(ctx).toEqual({ ip: '10.88.0.5', host: 'fleetops-m.goldbell.com.sg', userAgent: 'x'.repeat(512) });
  });
  it('nulls host and user-agent when absent', () => {
    expect(loginContext({ headers: new Headers() })).toEqual({ ip: 'unknown', host: null, userAgent: null });
  });
});

describe('recordLoginEvent', () => {
  it('inserts one row with every field bound', async () => {
    recordLoginEvent({
      surface: 'web-password', outcome: 'bad_password', email: 'a@b.com', userId: 7,
      ip: '10.88.0.5', host: 'fleetops-m.goldbell.com.sg', userAgent: 'ua',
    });
    await vi.waitFor(() => expect(m.query).toHaveBeenCalledTimes(1));
    expect(String(m.query.mock.calls[0][0])).toContain('INSERT INTO fc_login_events');
    expect(m.inputs).toEqual([
      ['surface', 'web-password'], ['outcome', 'bad_password'], ['email', 'a@b.com'], ['userId', 7],
      ['ip', '10.88.0.5'], ['host', 'fleetops-m.goldbell.com.sg'], ['ua', 'ua'],
    ]);
  });

  it('never throws and logs when the insert fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.query.mockRejectedValueOnce(new Error('boom'));
    expect(() =>
      recordLoginEvent({ surface: 'web-password', outcome: 'success', email: null, userId: null, ip: 'unknown', host: null, userAgent: null }),
    ).not.toThrow();
    await vi.waitFor(() => expect(err).toHaveBeenCalledWith('[login-events] insert failed:', expect.any(Error)));
    err.mockRestore();
  });
});
