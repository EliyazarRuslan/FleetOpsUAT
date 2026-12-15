import { expect, it, vi } from 'vitest';
import { agreementColumnsReady } from './agreementColumns';

const query = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({ request: () => ({ query }) }) }));

it('shares the probe, retries after a minute and remembers success', async () => {
  vi.useFakeTimers();
  try {
    query.mockResolvedValueOnce({ recordset: [{ ready: 0 }] }).mockResolvedValue({ recordset: [{ ready: 1 }] });
    expect(await Promise.all([agreementColumnsReady(), agreementColumnsReady()])).toEqual([false, false]);
    expect(query.mock.calls[0][0].match(/COL_LENGTH/g)).toHaveLength(4);
    vi.advanceTimersByTime(59999);
    expect(await agreementColumnsReady()).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(await agreementColumnsReady()).toBe(true);
    vi.advanceTimersByTime(90000);
    expect(await agreementColumnsReady()).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
