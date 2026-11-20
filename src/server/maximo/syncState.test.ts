import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ getPool: vi.fn(), getReadPool: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool, getReadPool: m.getReadPool,
  sql: { NVarChar: () => 'nv', Int: 'int', Bit: 'bit' },
}));

import { loadMaximoSyncState, readMaximoSyncState, writeMaximoSyncState } from './syncState';

function fakePool(rows: unknown[] = []) {
  const inputs: Record<string, unknown> = {};
  const captured = { text: '' };
  const req = {
    input: (n: string, _t: unknown, v: unknown) => { inputs[n] = v; return req; },
    query: async (t: string) => { captured.text = t; return { recordset: rows }; },
  };
  return { pool: { request: () => req }, inputs, captured };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('writeMaximoSyncState marker', () => {
  it('omitted marker keeps the stored one', async () => {
    const f = fakePool(); m.getPool.mockResolvedValue(f.pool);
    await writeMaximoSyncState('s', { status: 'OK', count: 1 });
    expect(f.inputs.keepMarker).toBe(1);
    expect(f.captured.text).toContain('CASE WHEN @keepMarker = 1');
  });
  it('a string or null marker is written', async () => {
    for (const marker of ['abc', null]) {
      const f = fakePool(); m.getPool.mockResolvedValue(f.pool);
      await writeMaximoSyncState('s', { status: 'OK', count: 1, marker });
      expect(f.inputs.keepMarker).toBe(0);
      expect(f.inputs.marker).toBe(marker);
    }
  });
});

describe('reading', () => {
  it('load throws on failure and returns null for no row', async () => {
    m.getReadPool.mockRejectedValue(new Error('down'));
    await expect(loadMaximoSyncState('s')).rejects.toThrow('down');
    m.getReadPool.mockResolvedValue(fakePool([]).pool);
    expect(await loadMaximoSyncState('s')).toBeNull();
  });
  it('read returns null and logs [maximo] when the read fails', async () => {
    m.getReadPool.mockRejectedValue(new Error('down'));
    expect(await readMaximoSyncState('s')).toBeNull();
    expect(String((console.error as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toContain('[maximo]');
  });
});
