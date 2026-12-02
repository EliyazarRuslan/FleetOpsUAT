import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackToBackExecutor } from './ledger';

type Result = { recordset: unknown[]; rowsAffected: number[] };
const calls: { text: string; inputs: Record<string, unknown> }[] = [];
let openRoots: string[] = [];
let failOn: RegExp | null = null;

vi.mock('@/lib/db', () => {
  const type = (name: string) => Object.assign((...a: unknown[]) => `${name}(${a.join(',')})`, { typeName: name });
  return { sql: { NVarChar: type('NVarChar'), Int: type('Int') } };
});

const fakeTx = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, value: unknown) {
        inputs[name] = value;
        return r;
      },
      async query(text: string): Promise<Result> {
        calls.push({ text, inputs });
        if (failOn?.test(text)) throw new Error('db down');
        if (/SELECT id, root_vehicle, assigned_at FROM fc_replacement_events/.test(text)) {
          const rows = openRoots.map((root, i) => ({ id: i + 1, root_vehicle: root, assigned_at: null }));
          return { recordset: rows, rowsAffected: [rows.length] };
        }
        return { recordset: [], rowsAffected: [1] };
      },
    };
    return r;
  },
};

import { BACK_TO_BACK_PENDING_QC, releaseBackToBackCover } from './cover';

/** The fake as the helpers' executor type (it implements only input/query). */
const tx = fakeTx as unknown as BackToBackExecutor;

const A = 'SKA5678B';
const B = 'SKC9012C';
const one = (re: RegExp) => {
  const found = calls.filter((c) => re.test(c.text));
  expect(found).toHaveLength(1);
  return found[0];
};

beforeEach(() => {
  calls.length = 0;
  openRoots = [B];
  failOn = null;
});

describe('releaseBackToBackCover', () => {
  it('A collected and covering nothing else: closes "A covers B" and frees A to Pending QC (pool + availability)', async () => {
    const writes = await releaseBackToBackCover(tx, { coveringVehicle: ' ska5678b ', root: 'skc9012c', by: 'Ravi Kumar' });
    const closed = one(/UPDATE fc_replacement_events[\s\S]*root_vehicle = @root/);
    expect(closed.inputs).toMatchObject({ cover: A, root: B, by: 'Ravi Kumar', st: 'Pending QC' });
    const pool = one(/UPDATE fc_replacement_pool/);
    expect(pool.text).toMatch(/replacement_for = NULL, status = @st/);
    expect(pool.inputs).toMatchObject({ cover: A, st: BACK_TO_BACK_PENDING_QC });
    const avail = one(/UPDATE fc_vehicle_availability/);
    expect(avail.text).toMatch(/SET status = @st, replacement_info = NULL/);
    expect(avail.text).toMatch(/status = 'Replacement'/);
    expect(avail.inputs).toMatchObject({ cover: A, st: 'Pending QC' });
    expect(writes).toEqual([
      { kind: 'COVER_EVENT_CLOSED', table: 'fc_replacement_events', coveringVehicle: A, rootVehicle: B },
      { kind: 'COVER_RELEASED', table: 'fc_replacement_pool', vehicle: A, status: 'Pending QC', poolRows: 1, availabilityRows: 1 },
    ]);
  });

  it('A still covers another car: only re-points pool + availability, A stays out', async () => {
    openRoots = ['SXX1111X', B];
    const writes = await releaseBackToBackCover(tx, { coveringVehicle: A, root: B, by: 'Office' });
    const pool = one(/UPDATE fc_replacement_pool/);
    expect(pool.text).not.toContain('status');
    expect(pool.inputs).toMatchObject({ cover: A, primary: 'SXX1111X' });
    const avail = one(/UPDATE fc_vehicle_availability/);
    expect(avail.inputs).toMatchObject({ cover: A, info: 'Replacement for SXX1111X' });
    expect(writes.map((w) => w.kind)).toEqual(['COVER_EVENT_CLOSED', 'POOL_REPOINTED', 'AVAILABILITY_REPOINTED']);
  });

  it('frees A only while its pool row still points at this root (or nothing)', async () => {
    await releaseBackToBackCover(tx, { coveringVehicle: A, root: B, by: 'Ravi' });
    const pool = one(/UPDATE fc_replacement_pool/);
    expect(pool.text).toMatch(/AND \(replacement_for IS NULL OR UPPER\(replacement_for\) = @root\)/);
    expect(pool.inputs.root).toBe(B);
  });

  it('A no longer covers this root (office re-assigned or released it) → no status or cover writes at all', async () => {
    openRoots = ['SXX1111X'];
    const writes = await releaseBackToBackCover(tx, { coveringVehicle: A, root: B, by: 'Ravi' });
    expect(writes).toEqual([]);
    expect(calls.filter((c) => /\bUPDATE\b/.test(c.text))).toEqual([]);
    openRoots = [];
    calls.length = 0;
    expect(await releaseBackToBackCover(tx, { coveringVehicle: A, root: B, by: 'Ravi' })).toEqual([]);
    expect(calls.filter((c) => /\bUPDATE\b/.test(c.text))).toEqual([]);
  });

  it('throws on a failed write so the caller’s transaction rolls back (never swallowed)', async () => {
    failOn = /UPDATE fc_replacement_pool/;
    await expect(releaseBackToBackCover(tx, { coveringVehicle: A, root: B, by: 'Ravi' })).rejects.toThrow('db down');
  });

  it('binds every plate — nothing interpolated', async () => {
    await releaseBackToBackCover(tx, { coveringVehicle: "A' OR 1=1 --", root: B, by: 'x' });
    for (const c of calls) expect(c.text).not.toContain("A' OR 1=1");
  });
});
