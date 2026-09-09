import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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
  const ORIGINAL_MOBILE_PUBLIC_HOSTS = process.env.MOBILE_PUBLIC_HOSTS;

  beforeEach(() => {
    delete process.env.MOBILE_PUBLIC_HOSTS;
  });

  afterEach(() => {
    if (ORIGINAL_MOBILE_PUBLIC_HOSTS === undefined) {
      delete process.env.MOBILE_PUBLIC_HOSTS;
    } else {
      process.env.MOBILE_PUBLIC_HOSTS = ORIGINAL_MOBILE_PUBLIC_HOSTS;
    }
  });

  it('captures ip (rightmost XFF) and a capped user-agent; host falls back to the raw Host header (X-Forwarded-Host ignored) when no public host is configured', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.9, 10.88.0.5',
      'x-forwarded-host': 'evil.example',
      host: 'localhost:4010',
      'user-agent': 'x'.repeat(600),
    });
    const ctx = loginContext({ headers });
    expect(ctx).toEqual({ ip: '10.88.0.5', host: 'localhost', userAgent: 'x'.repeat(512) });
  });

  it('nulls host and user-agent when absent', () => {
    expect(loginContext({ headers: new Headers() })).toEqual({ ip: 'unknown', host: null, userAgent: null });
  });

  it('uses the matched configured public host over a spoofed X-Forwarded-Host', () => {
    process.env.MOBILE_PUBLIC_HOSTS = 'fleetops-m.goldbell.com.sg';
    const headers = new Headers({
      host: 'fleetops-m.goldbell.com.sg:443',
      'x-forwarded-host': 'evil.example',
    });
    expect(loginContext({ headers }).host).toBe('fleetops-m.goldbell.com.sg');
  });

  it('caps an oversized Host header at 255 characters', () => {
    const headers = new Headers({ host: 'a'.repeat(300) });
    expect(loginContext({ headers }).host).toHaveLength(255);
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

describe('recordLoginEvent — throttled failure logging', () => {
  // Module state (lastErrorLogAt/suppressedErrors) is private to login-events.ts,
  // so isolate this test from every other test's failures (and from re-runs
  // under --sequence.shuffle) by resetting the module registry and importing a
  // fresh copy rather than relying on the statically-imported recordLoginEvent.
  let recordLoginEventFresh: typeof recordLoginEvent;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.resetModules();
    ({ recordLoginEvent: recordLoginEventFresh } = await import('./login-events'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errSpy.mockRestore();
    vi.useRealTimers();
  });

  it('throttles the failure log to once per 60s, reporting the suppressed count on the next log', async () => {
    m.query.mockRejectedValue(new Error('boom'));
    const event = { surface: 'web-password' as const, outcome: 'success' as const, email: null, userId: null, ip: 'unknown', host: null, userAgent: null };

    // First failure — logs immediately, no suppressed count.
    recordLoginEventFresh(event);
    await vi.advanceTimersByTimeAsync(0);
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(errSpy).toHaveBeenLastCalledWith('[login-events] insert failed:', expect.any(Error));

    // Second failure within the same 60s window — suppressed, no new log call.
    recordLoginEventFresh(event);
    await vi.advanceTimersByTimeAsync(0);
    expect(errSpy).toHaveBeenCalledTimes(1);

    // Advance past the window — next failure logs again, naming the suppressed one.
    vi.setSystemTime(new Date('2030-01-01T00:01:01Z'));
    recordLoginEventFresh(event);
    await vi.advanceTimersByTimeAsync(0);
    expect(errSpy).toHaveBeenCalledTimes(2);
    expect(errSpy).toHaveBeenLastCalledWith(
      '[login-events] insert failed (1 more suppressed in the last minute):',
      expect.any(Error),
    );
  });
});
