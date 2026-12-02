import { beforeEach, describe, expect, it, vi } from 'vitest';

// Real undo + checks + ledger + chain + custody code over a fake transaction
// that answers by SQL shape; only the feature switch, History table and the
// lane-rank clause are mocked.
type Result = { recordset: unknown[]; rowsAffected: number[] };

const h = vi.hoisted(() => ({
  calls: [] as { text: string; inputs: Record<string, unknown> }[],
  hasTable: vi.fn(),
  history: vi.fn(),
  ensureHistory: vi.fn(),
  failOn: null as RegExp | null,
  txs: [] as { begin: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn>; rollback: ReturnType<typeof vi.fn> }[],
}));

const A = 'SKA5678B';
const B = 'SKC9012C';
const R = 'SNB1234A';

interface Fx {
  row: Record<string, unknown> | null;
  lock: number;
  chained: boolean;
  bJob: Record<string, unknown> | null;
  readings: { role: string; stage: string; visit_seq: number | null }[];
  usage: { conditions: number; signed: number };
  reopen: string | null;
  source: Record<string, unknown> | null;
  cover: { covers_current: number; other_on_restore: number };
  openRoots: string[];
  prevLink: number[];
}
let fx: Fx;

function answer(text: string, inputs: Record<string, unknown>): Result {
  const rows = (recordset: unknown[]): Result => ({ recordset, rowsAffected: [recordset.length || 1] });
  if (/sp_getapplock/.test(text)) return rows([{ result: fx.lock }]);
  if (/SELECT source_job_id, b_job_id FROM fc_back_to_back/.test(text)) return rows(fx.row ? [fx.row] : []);
  if (/WHERE source_job_id = @jobId AND status <> 'UNDONE'/.test(text)) return rows(fx.chained ? [{ id: 99 }] : []);
  if (/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)/.test(text)) return rows(fx.row ? [fx.row] : []);
  if (/SET status = 'UNDONE'/.test(text)) return { recordset: [], rowsAffected: [fx.row?.status === 'OPEN' ? 1 : 0] };
  if (/SET status = 'OPEN', closed_how = NULL/.test(text)) return rows(fx.prevLink.map((id) => ({ id })));
  if (/FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(text)) {
    const job = inputs.id === 'job-b' ? fx.bJob : fx.source;
    return rows(job ? [job] : []);
  }
  if (/SELECT role, stage, visit_seq FROM fc_vehicle_readings/.test(text)) return { recordset: fx.readings, rowsAffected: [fx.readings.length] };
  if (/SELECT @conditions AS conditions/.test(text)) return rows([fx.usage]);
  if (/AS reopen_status/.test(text)) return rows([{ reopen_status: fx.reopen }]);
  if (/AS covers_current/.test(text)) return rows([fx.cover]);
  if (/SELECT id, root_vehicle, assigned_at FROM fc_replacement_events/.test(text)) {
    return rows(fx.openRoots.map((root, i) => ({ id: i + 1, root_vehicle: root, assigned_at: null })));
  }
  return { recordset: [], rowsAffected: [1] };
}

function makeExec() {
  return {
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
          return answer(text, inputs);
        },
      };
      return r;
    },
  };
}

vi.mock('@/lib/db', () => {
  const type = (name: string) => Object.assign((...a: unknown[]) => `${name}(${a.join(',')})`, { typeName: name });
  class Transaction {
    begin = vi.fn(async () => undefined);
    commit = vi.fn(async () => undefined);
    rollback = vi.fn(async () => undefined);
    request = makeExec().request;
    constructor() {
      h.txs.push(this);
    }
  }
  return {
    getPool: vi.fn(async () => makeExec()),
    getReadPool: vi.fn(async () => { throw new Error('read pool must not be used'); }),
    sql: { Transaction, MAX: 'MAX', NVarChar: type('NVarChar'), VarChar: type('VarChar'), Int: type('Int'), Decimal: type('Decimal') },
  };
});
vi.mock('./schema', () => ({ hasBackToBackTable: h.hasTable }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: h.history, ensureJobActionsTable: h.ensureHistory }));
vi.mock('@/server/detailing/laneOrder', () => ({
  laneRankMoveSetIfKnown: (next: { status?: string }) => `, lane_rank = LANE_MOVE(${next.status})`,
}));

import { reopenedSourcePairs, sourceVisitIndex, undoBackToBack, undoHistory, UNDONE_NOTE } from './undo';
import { bJobTouchedReason, isTakenInReading, type LockedJob } from './undoChecks';
import { mapBackToBackRow } from './ledger';

const ledgerRow = (over: Record<string, unknown> = {}) => ({
  id: 77, source_job_id: 'job-r', source_pair_seq: 2, b_job_id: 'job-b', customer_vehicle: R,
  planned_vehicle: A, actual_vehicle: B, customer_code: 'C001', company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE',
  reason_text: null, remark: null, photo_url: null, gps_lat: null, gps_lng: null,
  created_by_mobile_user_id: 'mu-1', created_by_name: 'Ravi Kumar', created_at: '2026-12-02T10:00:00.000',
  status: 'OPEN', closed_how: null, closed_at: null, closed_by: null, chain_root_id: null,
  undone_at: null, undone_by: null, undo_reason: null, ...over,
});

const bPair = { workshop: '', scope: 'Servicing', ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', startedAt: 'x', collectedAt: 'x', seq: 1 };
const sourcePairs = [
  { workshop: 'WS1', scope: 'Servicing', ccr: 'Ravi Kumar', seq: 1, completed: true },
  {
    workshop: '', scope: 'Returning of Vehicle', ccr: 'Ravi Kumar', seq: 2, collectedAt: 'c', returnedAt: '2026-12-02T02:00:00.000Z',
    returnedBy: 'Ravi Kumar', replacementKeptAt: '2026-12-02T02:00:00.000Z', replacementKeptBy: 'Ravi Kumar', backToBackId: 77, completed: true,
  },
];

const job = (id: string, status: string, pairs: unknown[], repl: string | null = null) => ({
  id, status, vehicle_number: id === 'job-b' ? B : R, replacement_vehicle: repl, workshop_scopes: JSON.stringify(pairs),
});

const actor = { name: 'Office Mei', email: 'mei@x.com' };
const input = { id: 77, reason: 'Wrong car picked', actor };
const tx = () => h.txs[h.txs.length - 1];
const writes = () => h.calls.filter((c) => /\b(INSERT|UPDATE)\b/.test(c.text) && !/sp_getapplock/.test(c.text));
const one = (re: RegExp) => {
  const found = h.calls.filter((c) => re.test(c.text));
  expect(found).toHaveLength(1);
  return found[0];
};

beforeEach(() => {
  h.calls.length = 0;
  h.txs.length = 0;
  h.failOn = null;
  h.hasTable.mockReset().mockResolvedValue(true);
  h.history.mockReset().mockResolvedValue(undefined);
  h.ensureHistory.mockReset().mockResolvedValue(undefined);
  fx = {
    row: ledgerRow(),
    lock: 0,
    chained: false,
    bJob: job('job-b', 'IN_PROGRESS', [bPair], A),
    // B taken in on its first visit: the Completed Job / Submit reading.
    readings: [{ role: 'USER', stage: 'COLLECTED', visit_seq: 1 }],
    usage: { conditions: 0, signed: 0 },
    reopen: null,
    source: job('job-r', 'COMPLETED', sourcePairs, A),
    cover: { covers_current: 1, other_on_restore: 0 },
    openRoots: [R],
    prevLink: [],
  };
});

describe('undoBackToBack — acceptance 9', () => {
  it('undoes in one transaction: row UNDONE, B job cancelled, cover back on R, custody closed, R job Ready To Return with A owed', async () => {
    const res = await undoBackToBack(input);
    expect(res.ok).toBe(true);
    expect(tx().commit).toHaveBeenCalledTimes(1);
    expect(tx().rollback).not.toHaveBeenCalled();

    expect(one(/SET status = 'UNDONE'/).inputs).toMatchObject({ id: 77, by: 'Office Mei', reason: 'Wrong car picked' });
    expect(one(/SET status = 'CANCELLED', updated_at/).inputs.id).toBe('job-b');
    expect(one(/UPDATE fc_mobile_dispatches/).text).toMatch(/case_type = 'DETAILING' AND case_id = @id AND status NOT IN \('COMPLETED', 'CANCELLED'\)/);

    // Cover: A over B closed as undone, A over R opened, pool + availability re-pointed to R.
    const closed = h.calls.find((c) => /SET released_at = GETDATE\(\), released_by = @by, released_status = @st/.test(c.text));
    expect(closed?.inputs).toMatchObject({ cover: A, root: B, st: 'Back-To-Back undone' });
    const opened = one(/INSERT INTO fc_replacement_events/);
    expect(opened.inputs).toMatchObject({ root: R, cover: A, source: 'BACK_TO_BACK' });
    expect(one(/UPDATE fc_replacement_pool/).inputs).toMatchObject({ cover: A, primary: R });
    expect(one(/UPDATE fc_vehicle_availability/).inputs).toMatchObject({ cover: A, info: `Replacement for ${R}` });

    expect(one(/UPDATE fc_vehicle_custody/).inputs).toMatchObject({ veh: B, job: 'job-b', notes: UNDONE_NOTE });

    const reopen = one(/SET status = 'READY_RETURN'/);
    expect(reopen.inputs.id).toBe('job-r');
    expect(reopen.text).toContain('ready_return_at = ISNULL(ready_return_at, GETDATE())');
    expect(reopen.text).toContain("LANE_MOVE('READY_RETURN')");
    const pairs = JSON.parse(String(reopen.inputs.scopes));
    expect(pairs[1].returnedAt).toBe('2026-12-02T02:00:00.000Z');
    expect(pairs[1]).not.toHaveProperty('replacementKeptAt');
    expect(pairs[1]).not.toHaveProperty('replacementKeptBy');
    expect(pairs[1]).not.toHaveProperty('backToBackId');
    expect(pairs[0]).toEqual(expect.objectContaining({ scope: 'Servicing', completed: true }));

    expect(h.history.mock.calls.map(([e]) => [e.jobId, e.action])).toEqual([
      ['job-r', 'BACK_TO_BACK'], ['job-b', 'JOB_CANCELLED'], ['job-b', 'BACK_TO_BACK'],
    ]);
    expect(h.history.mock.calls[0][0]).toMatchObject({ actorEmail: 'mei@x.com', actorName: 'Office Mei' });
    // No chain: no earlier link reopened.
    expect(h.calls.some((c) => /SET status = 'OPEN', closed_how = NULL/.test(c.text))).toBe(false);

    if (res.ok) {
      expect(res.writes.map((w) => w.kind)).toEqual([
        'LEDGER_ROW_UNDONE', 'B_JOB_CANCELLED', 'DISPATCH_CANCELLED', 'COVER_EVENT_CLOSED', 'COVER_EVENT_OPENED',
        'POOL_REPOINTED', 'AVAILABILITY_REPOINTED', 'CUSTODY_CLOSED', 'SOURCE_JOB_REOPENED',
        'HISTORY_RECORDED', 'HISTORY_RECORDED', 'HISTORY_RECORDED',
      ]);
      expect(res.sourceBefore).toBe('COMPLETED');
    }
  });

  it('keeps the lane rank when R is still Ready To Return', async () => {
    fx.source = job('job-r', 'READY_RETURN', sourcePairs, A);
    await undoBackToBack(input);
    expect(one(/SET status = 'READY_RETURN'/).text).not.toContain('LANE_MOVE');
  });

  it('locks B’s job (applock, then its row) before the ledger row', async () => {
    await undoBackToBack(input);
    const locks = h.calls.filter((c) => /sp_getapplock/.test(c.text)).map((c) => c.inputs.resource);
    expect(locks).toEqual(['back-to-back:job-b', 'back-to-back:job-r']);
    const at = (re: RegExp, id?: unknown) => h.calls.findIndex((c) => re.test(c.text) && (id === undefined || c.inputs.id === id));
    const bJobRow = at(/FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/, 'job-b');
    const ledgerRow = at(/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id/);
    const lastApplock = h.calls.map((c) => /sp_getapplock/.test(c.text)).lastIndexOf(true);
    expect(bJobRow).toBeGreaterThan(lastApplock);
    expect(ledgerRow).toBeGreaterThan(bJobRow);
  });

  it('allows B’s taken-in readings (USER START/COLLECTED on its first visit or no visit) and reads them by job id', async () => {
    fx.readings = [
      { role: 'USER', stage: 'COLLECTED', visit_seq: 1 },
      { role: 'user', stage: 'start', visit_seq: null },
    ];
    expect((await undoBackToBack(input)).ok).toBe(true);
    expect(one(/SELECT role, stage, visit_seq FROM fc_vehicle_readings WHERE job_id = @jobId/).inputs).toEqual({ jobId: 'job-b' });
    expect(one(/SELECT @conditions AS conditions/).inputs).toEqual({ jobId: 'job-b', inStage: 'cust-in' });
  });

  it('never touches trip claims (R’s claim stays: R really was delivered; B’s visit made none) and History says nothing about one', async () => {
    await undoBackToBack(input);
    expect(h.calls.some((c) => /fc_runner_submissions/.test(c.text))).toBe(false);
    for (const [line] of h.history.mock.calls) expect(String(line.detail)).not.toMatch(/claim/i);
  });

  it('checks the reopen request through a column guard', async () => {
    await undoBackToBack(input);
    const q = one(/AS reopen_status/);
    expect(q.text).toContain("COL_LENGTH('fc_detailing_jobs', 'reopen_status') IS NOT NULL");
    expect(q.inputs).toEqual({ id: 'job-r' });
  });

  it('undoing a chain link reopens the link before it (A owed on its B job again)', async () => {
    fx.row = ledgerRow({ id: 78, source_job_id: 'job-r', chain_root_id: 70 });
    fx.source = job('job-r', 'COMPLETED', [{ ...sourcePairs[1], backToBackId: 78 }], A);
    fx.prevLink = [70];
    const res = await undoBackToBack({ ...input, id: 78 });
    expect(res.ok).toBe(true);
    const reopenLink = one(/SET status = 'OPEN', closed_how = NULL/);
    expect(reopenLink.inputs.jobId).toBe('job-r');
    expect(reopenLink.text).toContain("status = 'CLOSED' AND closed_how = 'CHAINED'");
    if (res.ok) expect(res.writes).toContainEqual({ kind: 'LEDGER_ROW_REOPENED', table: 'fc_back_to_back', id: 70 });
  });
});

describe('undoBackToBack — refusals write nothing and roll back', () => {
  const cases: [string, () => void, string, number][] = [
    ['row missing', () => { fx.row = null; }, 'NOT_FOUND', 404],
    ['row already closed', () => { fx.row = ledgerRow({ status: 'CLOSED', closed_how: 'SEPARATE' }); }, 'NOT_OPEN', 409],
    ['row already undone', () => { fx.row = ledgerRow({ status: 'UNDONE' }); }, 'NOT_OPEN', 409],
    ['B job started the next Back-To-Back', () => { fx.chained = true; }, 'CHAINED_INTO', 409],
    ['no B job on the row', () => { fx.row = ledgerRow({ b_job_id: null }); }, 'B_JOB_MISSING', 409],
    ['B job row gone', () => { fx.bJob = null; }, 'B_JOB_MISSING', 409],
    ['B job Ready To Return', () => { fx.bJob = job('job-b', 'READY_RETURN', [bPair], A); }, 'B_JOB_MOVED_ON', 409],
    ['B job completed', () => { fx.bJob = job('job-b', 'COMPLETED', [bPair], A); }, 'B_JOB_MOVED_ON', 409],
    ['B job has a second visit', () => { fx.bJob = job('job-b', 'WORKSHOP', [bPair, { ...bPair, seq: 2 }], A); }, 'B_JOB_HAS_MORE_VISITS', 409],
    ['B job visit returned', () => { fx.bJob = job('job-b', 'WORKSHOP', [{ ...bPair, returnedAt: 'r' }], A); }, 'B_JOB_MOVED_ON', 409],
    ['B job has a Return reading', () => { fx.readings.push({ role: 'USER', stage: 'RETURN', visit_seq: 1 }); }, 'B_JOB_VOUCHER_USED', 409],
    ['B job has a replacement reading', () => { fx.readings.push({ role: 'REPLACEMENT', stage: 'COLLECTED', visit_seq: 1 }); }, 'B_JOB_VOUCHER_USED', 409],
    ['B job has a reading on a later visit', () => { fx.readings.push({ role: 'USER', stage: 'START', visit_seq: 2 }); }, 'B_JOB_VOUCHER_USED', 409],
    ['B job has a later condition', () => { fx.usage = { conditions: 1, signed: 0 }; }, 'B_JOB_VOUCHER_USED', 409],
    ['B job voucher signed', () => { fx.usage = { conditions: 0, signed: 1 }; }, 'B_JOB_VOUCHER_USED', 409],
    ['R job has a reopen request pending', () => { fx.reopen = 'PENDING'; }, 'SOURCE_JOB_CHANGED', 409],
    ['R job cancelled', () => { fx.source = job('job-r', 'CANCELLED', sourcePairs, A); }, 'SOURCE_JOB_CHANGED', 409],
    ['R job replacement changed', () => { fx.source = job('job-r', 'COMPLETED', sourcePairs, 'SZZ1111Z'); }, 'SOURCE_JOB_CHANGED', 409],
    ['R job visit gone', () => { fx.source = job('job-r', 'COMPLETED', [sourcePairs[0]], A); }, 'SOURCE_JOB_CHANGED', 409],
    ['A no longer covers B', () => { fx.cover = { covers_current: 0, other_on_restore: 0 }; }, 'COVER_CHANGED', 409],
    ['R covered by another car', () => { fx.cover = { covers_current: 1, other_on_restore: 1 }; }, 'COVER_CHANGED', 409],
    ['applock timed out', () => { fx.lock = -1; }, 'BUSY', 409],
  ];
  it.each(cases)('%s → %s', async (_name, arrange, code, status) => {
    arrange();
    const res = await undoBackToBack(input);
    expect(res).toMatchObject({ ok: false, code, status });
    expect(writes()).toEqual([]);
    expect(h.history).not.toHaveBeenCalled();
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
  });

  it('503 when the table is missing; no transaction opened', async () => {
    h.hasTable.mockResolvedValue(false);
    expect(await undoBackToBack(input)).toMatchObject({ ok: false, status: 503, code: 'BACK_TO_BACK_NOT_SET_UP' });
    expect(h.txs).toHaveLength(0);
  });

  it('a DB failure mid-way rolls everything back and rethrows', async () => {
    h.failOn = /UPDATE fc_vehicle_custody/;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(undoBackToBack(input)).rejects.toThrow('db down');
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});

describe('undo helpers', () => {
  const locked = (over: Partial<LockedJob> = {}): LockedJob => ({
    id: 'job-b', status: 'IN_PROGRESS', vehicleNumber: B, replacementVehicle: A, pairs: [bPair], ...over,
  });
  const none = { readings: 0, conditions: 0, signed: 0 };

  it('isTakenInReading: USER START/COLLECTED on the first visit or with no visit number only', () => {
    expect(isTakenInReading({ role: 'USER', stage: 'COLLECTED', visitSeq: 1 }, 1)).toBe(true);
    expect(isTakenInReading({ role: 'USER', stage: 'START', visitSeq: null }, 1)).toBe(true);
    expect(isTakenInReading({ role: 'USER', stage: 'COLLECTED', visitSeq: 3 }, 3)).toBe(true);
    expect(isTakenInReading({ role: 'USER', stage: 'COLLECTED', visitSeq: 2 }, 1)).toBe(false);
    expect(isTakenInReading({ role: 'USER', stage: 'RETURN', visitSeq: 1 }, 1)).toBe(false);
    expect(isTakenInReading({ role: 'USER', stage: 'HANDOVER', visitSeq: 1 }, 1)).toBe(false);
    expect(isTakenInReading({ role: 'REPLACEMENT', stage: 'START', visitSeq: 1 }, 1)).toBe(false);
    expect(isTakenInReading({ role: null, stage: null, visitSeq: null }, 1)).toBe(false);
  });

  it('B job untouched: one open visit, WORKSHOP after its first visit is fine, no later records', () => {
    expect(bJobTouchedReason(locked(), none)).toBeNull();
    expect(bJobTouchedReason(locked({ status: 'WORKSHOP', pairs: [{ ...bPair, completed: true }] }), none)).toBeNull();
    expect(bJobTouchedReason(locked({ pairs: [{ ...bPair, unsuccessful: true }] }), none)).toBe('B_JOB_MOVED_ON');
    expect(bJobTouchedReason(locked({ status: 'FAILED' }), none)).toBe('B_JOB_MOVED_ON');
  });

  it('finds the source visit by backToBackId, else by the row’s visit number (returned)', () => {
    const pairs = sourcePairs.map((p) => ({ ...p }));
    expect(sourceVisitIndex(pairs, { id: 77, sourcePairSeq: 9 })).toBe(1);
    const noLink = pairs.map((p) => {
      const copy: Record<string, unknown> = { ...p };
      delete copy.backToBackId;
      return copy as typeof p;
    });
    expect(sourceVisitIndex(noLink, { id: 77, sourcePairSeq: 2 })).toBe(1);
    expect(sourceVisitIndex(noLink, { id: 77, sourcePairSeq: 1 })).toBe(-1);
  });

  it('reopenedSourcePairs leaves the input untouched', () => {
    const pairs = sourcePairs.map((p) => ({ ...p }));
    const next = reopenedSourcePairs(pairs, 1);
    expect(pairs[1].backToBackId).toBe(77);
    expect(next[1].returnedAt).toBe(pairs[1].returnedAt);
    expect(next[1].backToBackId).toBeUndefined();
  });

  it('history copy names R, A and B', () => {
    const lines = undoHistory(mapBackToBackRow(ledgerRow()), 'Wrong car');
    expect(lines[0].reason).toBe(`Back-To-Back undone: back to Ready To Return, replacement ${A} still owed`);
    expect(lines[1].reason).toBe('Back-To-Back undone: Wrong car');
    expect(lines[2].detail).toBe(`Replacement ${A} covers ${R} again · Wrong car`);
  });
});
