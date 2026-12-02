import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackToBackExecutor } from './ledger';
import type { BackToBackRecord } from '@/lib/backToBack/types';

// ── Fake transaction: every query recorded, answers by SQL shape ──────────────
type Result = { recordset: unknown[]; rowsAffected: number[] };

const h = vi.hoisted(() => ({
  calls: [] as { text: string; inputs: Record<string, unknown> }[],
  hasTable: vi.fn(),
  history: vi.fn(),
  failOn: null as RegExp | null,
}));

vi.mock('@/lib/db', () => {
  const type = (name: string) => Object.assign((...a: unknown[]) => `${name}(${a.join(',')})`, { typeName: name });
  return {
    getReadPool: vi.fn(async () => { throw new Error('read pool must not be used'); }),
    sql: { NVarChar: type('NVarChar'), VarChar: type('VarChar'), Int: type('Int'), Decimal: type('Decimal'), MAX: 'MAX' },
  };
});
vi.mock('./schema', () => ({ hasBackToBackTable: h.hasTable }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: h.history }));

const A = 'SKA5678B';
const B = 'SKC9012C';
const R = 'SNB1234A';

const ledgerRow = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 77, source_job_id: 'job-r', source_pair_seq: 2, b_job_id: 'job-b', customer_vehicle: R,
  planned_vehicle: A, actual_vehicle: B, customer_code: 'C001', company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE',
  reason_text: null, remark: null, photo_url: null, gps_lat: null, gps_lng: null,
  created_by_mobile_user_id: 'mu-1', created_by_name: 'Ravi Kumar', created_at: '2026-12-02T10:00:00.000',
  status: 'OPEN', closed_how: null, closed_at: null, closed_by: null, chain_root_id: null,
  undone_at: null, undone_by: null, undo_reason: null, ...over,
});

interface Fx {
  openRow: Record<string, unknown> | null;
  scopes: unknown[] | null;
  closeRows: number;
  openRoots: string[];
  /** B job status after the SEPARATE update (OUTPUT INSERTED.status). */
  bJobStatus: string | null;
  /** Open BACK_TO_BACK custody leg ids on the completing job. */
  openLegs: number[];
}
let fx: Fx;

const fakeTx = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, value: unknown) {
        inputs[name] = value;
        return r;
      },
      async query(text: string): Promise<Result> {
        h.calls.push({ text, inputs });
        if (h.failOn?.test(text)) throw new Error('db down');
        const rows = (recordset: unknown[]): Result => ({ recordset, rowsAffected: [recordset.length || 1] });
        if (/SELECT TOP 1 id FROM fc_back_to_back/.test(text)) return rows(fx.openRow ? [{ id: fx.openRow.id }] : []);
        if (/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/.test(text)) return rows(fx.openRow ? [fx.openRow] : []);
        if (/SELECT workshop_scopes FROM fc_detailing_jobs/.test(text)) {
          return rows(fx.scopes ? [{ workshop_scopes: JSON.stringify(fx.scopes) }] : []);
        }
        if (/UPDATE fc_back_to_back/.test(text)) return { recordset: [], rowsAffected: [fx.closeRows] };
        if (/UPDATE fc_detailing_jobs[\s\S]*OUTPUT INSERTED\.status/.test(text)) {
          return { recordset: fx.bJobStatus ? [{ status: fx.bJobStatus }] : [], rowsAffected: [fx.bJobStatus ? 1 : 0] };
        }
        if (/SELECT id FROM fc_vehicle_custody/.test(text)) return rows(fx.openLegs.map((id) => ({ id })));
        if (/SELECT id, root_vehicle, assigned_at FROM fc_replacement_events/.test(text)) {
          return rows(fx.openRoots.map((root, i) => ({ id: i + 1, root_vehicle: root, assigned_at: null })));
        }
        return { recordset: [], rowsAffected: [1] };
      },
    };
    return r;
  },
};

import { mapBackToBackRow } from './ledger';

/** The fake as the helpers' executor type (it implements only input/query). */
const tx = fakeTx as unknown as BackToBackExecutor;
import {
  chainBackToBack,
  closeBackToBackOnCompletion,
  closeOpenBackToBack,
  DELIVERED_TO_CUSTOMER,
  returnVisitOutcome,
} from './close';

const actor = { name: 'Ravi Kumar', email: 'ravi@x.com' };
const one = (re: RegExp) => {
  const found = h.calls.filter((c) => re.test(c.text));
  expect(found).toHaveLength(1);
  return found[0];
};
const none = (re: RegExp) => expect(h.calls.filter((c) => re.test(c.text))).toEqual([]);

const B2B_PAIR = { workshop: '', scope: 'Servicing', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', collectedAt: 't0', completed: true };
const returnPair = (over: Record<string, unknown> = {}) => ({
  workshop: '', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com',
  collectedAt: 't1', returnedAt: 't2', completed: true, ...over,
});

beforeEach(() => {
  h.calls.length = 0;
  h.failOn = null;
  h.hasTable.mockReset().mockResolvedValue(true);
  h.history.mockReset().mockResolvedValue(undefined);
  fx = { openRow: ledgerRow(), scopes: [B2B_PAIR, returnPair()], closeRows: 1, openRoots: [B], bJobStatus: 'WORKSHOP', openLegs: [] };
});

describe('returnVisitOutcome', () => {
  it('reads the latest done Returning of Vehicle visit', () => {
    expect(returnVisitOutcome([])).toBe('NO_RETURN');
    expect(returnVisitOutcome([B2B_PAIR] as never)).toBe('NO_RETURN');
    expect(returnVisitOutcome([B2B_PAIR, returnPair()] as never)).toBe('COLLECTED');
    expect(returnVisitOutcome([B2B_PAIR, returnPair({ replacementKeptAt: 't2' })] as never)).toBe('KEPT');
    // A later visit that kept A wins over an earlier one.
    expect(returnVisitOutcome([returnPair(), returnPair({ seq: 3, replacementKeptAt: 't3' })] as never)).toBe('KEPT');
    // Unsuccessful or not-yet-done return visits do not count.
    expect(returnVisitOutcome([returnPair({ unsuccessful: true })] as never)).toBe('NO_RETURN');
    expect(returnVisitOutcome([returnPair({ returnedAt: undefined, completed: false })] as never)).toBe('NO_RETURN');
  });
});

describe('closeBackToBackOnCompletion — acceptance 6 (B returned later, A collected)', () => {
  it('closes the row SWAP, releases "A covers B", frees A to Pending QC, closes B’s custody, History on both jobs', async () => {
    const out = await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor });
    expect(out).toMatchObject({ kind: 'CLOSED', id: 77 });

    const lookup = one(/SELECT TOP 1 id FROM fc_back_to_back/);
    expect(lookup.text).toMatch(/AND b_job_id = @jobId/);
    expect(lookup.text).not.toMatch(/UPDLOCK|HOLDLOCK|ROWLOCK/);
    expect(lookup.inputs.jobId).toBe('job-b');
    expect(one(/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/).inputs.id).toBe(77);

    const closed = one(/UPDATE fc_back_to_back/);
    expect(closed.inputs).toMatchObject({ id: 77, how: 'SWAP', by: 'Ravi Kumar' });

    const released = one(/UPDATE fc_replacement_events[\s\S]*root_vehicle = @root/);
    expect(released.inputs).toMatchObject({ cover: A, root: B, st: 'Pending QC' });
    const pool = one(/UPDATE fc_replacement_pool/);
    expect(pool.inputs).toMatchObject({ cover: A, st: 'Pending QC' });
    expect(pool.text).toContain('replacement_for = NULL');
    one(/UPDATE fc_vehicle_availability/);

    const custody = one(/UPDATE fc_vehicle_custody/);
    expect(custody.inputs).toMatchObject({ veh: B, job: 'job-b', notes: DELIVERED_TO_CUSTOMER });
    expect(DELIVERED_TO_CUSTOMER).toBe('Delivered to customer');

    // B's job keeps its replacement facts (A really was collected on it).
    none(/replacement_decision/);

    const lines = h.history.mock.calls.map(([entry, exec]) => ({ ...entry, onTx: exec === tx }));
    expect(lines.map((l) => [l.jobId, l.action, l.onTx])).toEqual([
      ['job-r', 'BACK_TO_BACK', true],
      ['job-b', 'BACK_TO_BACK', true],
    ]);
    expect(lines[0].reason).toContain('closed');
    expect(lines[0].reason).toContain(A);
    expect(lines[1].reason).toContain(A);
    expect(lines[0]).toMatchObject({ actorEmail: 'ravi@x.com', actorName: 'Ravi Kumar' });

    if (out.kind !== 'CLOSED') throw new Error('not closed');
    expect(out.writes.map((w) => w.kind)).toEqual([
      'LEDGER_ROW_CLOSED', 'COVER_EVENT_CLOSED', 'COVER_RELEASED', 'CUSTODY_CLOSED', 'HISTORY_RECORDED', 'HISTORY_RECORDED',
    ]);
  });

  it('A kept with the customer on B’s return → the row stays OPEN; B was handed back, so its custody leg closes', async () => {
    fx.scopes = [B2B_PAIR, returnPair({ replacementKeptAt: 't2' })];
    const out = await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor });
    expect(out).toMatchObject({ kind: 'STILL_OWED', id: 77, outcome: 'KEPT' });
    if (out.kind !== 'STILL_OWED') throw new Error('not still owed');
    expect(out.writes.map((w) => w.kind)).toEqual(['CUSTODY_CLOSED']);
    expect(one(/UPDATE fc_vehicle_custody/).inputs).toMatchObject({ veh: B, job: 'job-b', notes: DELIVERED_TO_CUSTOMER });
    none(/UPDATE fc_back_to_back|fc_replacement|replacement_decision|INSERT/);
    expect(h.history).not.toHaveBeenCalled();
  });

  it('Submit answered "replacement stays with customer" (no Return press) → KEPT, the row stays OPEN, B’s leg closes', async () => {
    // The pair carries no replacementKeptAt (only the Submit fallback said so).
    const out = await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor, replacementStaysOut: true });
    expect(out).toMatchObject({ kind: 'STILL_OWED', id: 77, outcome: 'KEPT' });
    expect(one(/UPDATE fc_vehicle_custody/).inputs).toMatchObject({ veh: B, job: 'job-b' });
    none(/UPDATE fc_back_to_back|fc_replacement|INSERT/);
    expect(h.history).not.toHaveBeenCalled();
  });

  it('replacementStaysOut false behaves like absent (A collected → SWAP)', async () => {
    expect(await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor, replacementStaysOut: false }))
      .toMatchObject({ kind: 'CLOSED', id: 77 });
  });

  it('no return visit done yet → the row stays OPEN and B (still with GBCR) keeps its custody leg', async () => {
    fx.scopes = [B2B_PAIR];
    expect(await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor }))
      .toEqual({ kind: 'STILL_OWED', id: 77, outcome: 'NO_RETURN', writes: [] });
    none(/\b(UPDATE|INSERT)\b/);
  });

  it('normal completion (no open row, no Back-To-Back leg) writes nothing and takes no locking hint', async () => {
    fx.openRow = null;
    expect(await closeBackToBackOnCompletion(tx, { jobId: 'job-x', actor })).toEqual({ kind: 'NONE' });
    none(/\b(UPDATE|INSERT)\b/);
    none(/SELECT workshop_scopes/);
    none(/UPDLOCK|HOLDLOCK|ROWLOCK/);
  });

  it('no open row but the job still holds an open BACK_TO_BACK leg (e.g. after “collected separately”) → the leg closes as delivered', async () => {
    fx.openRow = null;
    fx.openLegs = [31];
    const out = await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor });
    expect(out).toMatchObject({ kind: 'B_DELIVERED' });
    const legs = one(/SELECT id FROM fc_vehicle_custody/);
    expect(legs.text).toMatch(/job_id = @job/);
    expect(legs.text).toContain("purpose = 'BACK_TO_BACK'");
    expect(legs.text).toContain('in_at IS NULL');
    expect(legs.text).not.toMatch(/UPDLOCK|HOLDLOCK|ROWLOCK/);
    expect(legs.inputs.job).toBe('job-b');
    const closed = one(/UPDATE fc_vehicle_custody/);
    expect(closed.text).toContain("purpose = 'BACK_TO_BACK'");
    expect(closed.inputs).toMatchObject({ job: 'job-b', notes: DELIVERED_TO_CUSTOMER });
    if (out.kind !== 'B_DELIVERED') throw new Error('not delivered');
    expect(out.writes).toEqual([expect.objectContaining({ kind: 'CUSTODY_CLOSED', jobId: 'job-b', rows: 1 })]);
    none(/UPDATE fc_back_to_back|fc_replacement/);
  });

  it('feature off (no table) → nothing read beyond the switch, nothing written', async () => {
    h.hasTable.mockResolvedValue(false);
    expect(await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor })).toEqual({ kind: 'NONE' });
    expect(h.calls).toEqual([]);
  });

  it('no job id → nothing at all', async () => {
    expect(await closeBackToBackOnCompletion(tx, { jobId: undefined, actor })).toEqual({ kind: 'NONE' });
    expect(h.hasTable).not.toHaveBeenCalled();
  });

  it('A still covers another car → only re-pointed, A stays out', async () => {
    fx.openRoots = ['SXX1111X', B];
    const out = await closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor });
    if (out.kind !== 'CLOSED') throw new Error('not closed');
    expect(out.writes.map((w) => w.kind)).toContain('POOL_REPOINTED');
    expect(out.writes.map((w) => w.kind)).not.toContain('COVER_RELEASED');
  });

  it('throws on a DB failure so the completion transaction rolls back', async () => {
    h.failOn = /UPDATE fc_vehicle_custody/;
    await expect(closeBackToBackOnCompletion(tx, { jobId: 'job-b', actor })).rejects.toThrow('db down');
  });
});

describe('closeOpenBackToBack — SEPARATE (office: A collected separately)', () => {
  it('closes SEPARATE, releases the cover, drops B’s replacement (plate + model too), keeps B’s custody open while B’s job runs', async () => {
    const row = mapBackToBackRow(ledgerRow());
    const writes = await closeOpenBackToBack(tx, row as BackToBackRecord, { how: 'SEPARATE', actor: { name: 'Office Mei', email: 'mei@x.com' }, note: 'Driver took A' });
    expect(writes?.map((w) => w.kind)).toEqual([
      'LEDGER_ROW_CLOSED', 'COVER_EVENT_CLOSED', 'COVER_RELEASED', 'B_JOB_REPLACEMENT_DROPPED', 'HISTORY_RECORDED', 'HISTORY_RECORDED',
    ]);
    expect(one(/UPDATE fc_back_to_back/).inputs).toMatchObject({ id: 77, how: 'SEPARATE', by: 'Office Mei' });
    const drop = one(/replacement_decision/);
    expect(drop.text).toMatch(/replacement_decision = 'NONE'/);
    // M1: A is no longer owed on B's job — the plate and model go too.
    expect(drop.text).toMatch(/replacement_vehicle = NULL/);
    expect(drop.text).toMatch(/replacement_vehicle_model = NULL/);
    expect(drop.inputs.id).toBe('job-b');
    none(/UPDATE fc_vehicle_custody/);
    expect(String(h.history.mock.calls[0][0].detail)).toContain('Driver took A');
  });

  it.each(['COMPLETED', 'CANCELLED', 'FAILED'])('B’s job already %s → B is no longer with GBCR, so its BACK_TO_BACK leg closes too', async (status) => {
    fx.bJobStatus = status;
    const row = mapBackToBackRow(ledgerRow());
    const writes = await closeOpenBackToBack(tx, row, { how: 'SEPARATE', actor });
    expect(writes?.map((w) => w.kind)).toEqual([
      'LEDGER_ROW_CLOSED', 'COVER_EVENT_CLOSED', 'COVER_RELEASED', 'B_JOB_REPLACEMENT_DROPPED', 'CUSTODY_CLOSED', 'HISTORY_RECORDED', 'HISTORY_RECORDED',
    ]);
    expect(one(/UPDATE fc_vehicle_custody/).inputs).toMatchObject({ veh: B, job: 'job-b', notes: DELIVERED_TO_CUSTOMER });
  });

  it('null (nothing else written) when the row is no longer OPEN', async () => {
    fx.closeRows = 0;
    const row = mapBackToBackRow(ledgerRow());
    expect(await closeOpenBackToBack(tx, row, { how: 'SEPARATE', actor })).toBeNull();
    none(/fc_replacement|fc_vehicle|replacement_decision/);
  });
});

describe('chainBackToBack (B’s return became the next Back-To-Back)', () => {
  it('closes the old row CHAINED, closes B’s custody as delivered, History on the first job', async () => {
    const row = mapBackToBackRow(ledgerRow());
    const writes = await chainBackToBack(tx, { row, nextVehicle: 'SKD3456D', actor });
    expect(one(/UPDATE fc_back_to_back/).inputs).toMatchObject({ id: 77, how: 'CHAINED' });
    expect(one(/UPDATE fc_vehicle_custody/).inputs).toMatchObject({ veh: B, job: 'job-b', notes: 'Delivered to customer' });
    none(/fc_replacement_events|fc_replacement_pool/);
    expect(h.history.mock.calls.map(([e]) => e.jobId)).toEqual(['job-r']);
    expect(String(h.history.mock.calls[0][0].reason)).toContain('SKD3456D');
    expect(writes.map((w) => w.kind)).toEqual(['LEDGER_ROW_CLOSED', 'CUSTODY_CLOSED', 'HISTORY_RECORDED']);
  });

  it('throws when the old row is no longer OPEN (the confirm rolls back)', async () => {
    fx.closeRows = 0;
    const row = mapBackToBackRow(ledgerRow());
    await expect(chainBackToBack(tx, { row, nextVehicle: 'SKD3456D', actor })).rejects.toThrow();
  });
});
