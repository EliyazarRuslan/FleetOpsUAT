import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: {}, getPool: vi.fn(), getReadPool: vi.fn() }));

import { PreopenError } from './errors';
import { allocatePreopenRef } from './refNo';
import type { Exec } from './txn';

const execReturning = (query: ReturnType<typeof vi.fn>): Exec =>
  (() => ({ query })) as unknown as Exec;

describe('allocatePreopenRef', () => {
  it('bumps the yearly counter under UPDLOCK + HOLDLOCK on the caller exec and formats POC-YYYY-NNNNN', async () => {
    const query = vi.fn().mockResolvedValue({ recordset: [{ yr: 2026, last_no: 1 }] });
    await expect(allocatePreopenRef(execReturning(query))).resolves.toBe('POC-2026-00001');
    expect(query).toHaveBeenCalledTimes(1);
    const text = String(query.mock.calls[0][0]);
    expect(text).toMatch(/MERGE fc_preopen_check_counters WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(text).toMatch(/OUTPUT inserted\.yr, inserted\.last_no/);
    expect(text).toMatch(/INSERT \(yr, last_no\) VALUES \(s\.yr, 1\)/);
  });

  it('pads larger numbers and coerces driver values', async () => {
    const query = vi.fn().mockResolvedValue({ recordset: [{ yr: '2027', last_no: '1234' }] });
    await expect(allocatePreopenRef(execReturning(query))).resolves.toBe('POC-2027-01234');
  });

  it('maps a CHECK violation (547) to SEQUENCE_EXHAUSTED', async () => {
    const query = vi.fn().mockRejectedValue(Object.assign(new Error('check'), { number: 547 }));
    const err = await allocatePreopenRef(execReturning(query)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PreopenError);
    expect((err as PreopenError).code).toBe('SEQUENCE_EXHAUSTED');
    expect((err as PreopenError).status).toBe(409);
  });

  it('rethrows any other error unchanged', async () => {
    const boom = Object.assign(new Error('deadlock'), { number: 1205 });
    const query = vi.fn().mockRejectedValue(boom);
    await expect(allocatePreopenRef(execReturning(query))).rejects.toBe(boom);
  });

  it('throws when the counter returns no row', async () => {
    const query = vi.fn().mockResolvedValue({ recordset: [] });
    await expect(allocatePreopenRef(execReturning(query))).rejects.toThrow(/counter returned no row/);
  });
});
