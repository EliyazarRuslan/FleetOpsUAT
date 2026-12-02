import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// Real ledger + close + cover code over a fake transaction; only auth, the
// feature switch, History and audit are mocked.
type Result = { recordset: unknown[]; rowsAffected: number[] };

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    requireModuleAction: vi.fn(),
    hasTable: vi.fn(),
    recordJobAction: vi.fn(),
    ensureJobActionsTable: vi.fn(),
    resolveActorName: vi.fn(),
    logActionAudit: vi.fn(),
    calls: [] as { text: string; inputs: Record<string, unknown>; via: 'tx' | 'pool' }[],
    txs: [] as { begin: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn>; rollback: ReturnType<typeof vi.fn> }[],
    row: null as Record<string, unknown> | null,
    failOn: null as RegExp | null,
  };
});

function answer(text: string): Result {
  if (/SELECT b_job_id FROM fc_back_to_back WHERE id = @id/.test(text)) {
    return { recordset: m.row ? [{ b_job_id: m.row.b_job_id }] : [], rowsAffected: [m.row ? 1 : 0] };
  }
  // A still covers B (the cover release only writes while it does).
  if (/SELECT id, root_vehicle, assigned_at FROM fc_replacement_events/.test(text)) {
    return { recordset: [{ id: 1, root_vehicle: 'SKC9012C', assigned_at: null }], rowsAffected: [1] };
  }
  if (/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)/.test(text)) return { recordset: m.row ? [m.row] : [], rowsAffected: [m.row ? 1 : 0] };
  if (/UPDATE fc_back_to_back/.test(text)) return { recordset: [], rowsAffected: [m.row?.status === 'OPEN' ? 1 : 0] };
  return { recordset: [], rowsAffected: [1] };
}

function makeExec(via: 'tx' | 'pool') {
  return {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(name: string, _t: unknown, value: unknown) {
          inputs[name] = value;
          return r;
        },
        async query(text: string): Promise<Result> {
          m.calls.push({ text, inputs, via });
          if (m.failOn?.test(text)) throw new Error('db down');
          return answer(text);
        },
      };
      return r;
    },
  };
}

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => {
  const type = (name: string) => Object.assign((...a: unknown[]) => `${name}(${a.join(',')})`, { typeName: name });
  class Transaction {
    begin = vi.fn(async () => undefined);
    commit = vi.fn(async () => undefined);
    rollback = vi.fn(async () => undefined);
    request = makeExec('tx').request;
    constructor() {
      m.txs.push(this);
    }
  }
  return {
    getPool: vi.fn(async () => makeExec('pool')),
    getReadPool: vi.fn(async () => makeExec('pool')),
    sql: { Transaction, MAX: 'MAX', NVarChar: type('NVarChar'), VarChar: type('VarChar'), Int: type('Int'), Decimal: type('Decimal') },
  };
});
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: m.hasTable }));
vi.mock('@/server/detailing/jobActions', () => ({
  recordJobAction: m.recordJobAction,
  ensureJobActionsTable: m.ensureJobActionsTable,
  resolveActorName: m.resolveActorName,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));

import { POST } from './route';

const A = 'SKA5678B';
const B = 'SKC9012C';
const USER = { userId: 7, email: 'mei@x.com', role: 'cce', roles: ['cce'], branchId: null };

const ledgerRow = (over: Record<string, unknown> = {}) => ({
  id: 77, source_job_id: 'job-r', source_pair_seq: 2, b_job_id: 'job-b', customer_vehicle: 'SNB1234A',
  planned_vehicle: A, actual_vehicle: B, customer_code: 'C001', company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE',
  reason_text: null, remark: null, photo_url: null, gps_lat: null, gps_lng: null,
  created_by_mobile_user_id: 'mu-1', created_by_name: 'Ravi Kumar', created_at: '2026-12-02T10:00:00.000',
  status: 'OPEN', closed_how: null, closed_at: null, closed_by: null, chain_root_id: null,
  undone_at: null, undone_by: null, undo_reason: null, ...over,
});

const req = (body: unknown = {}) =>
  new NextRequest('http://localhost/api/back-to-back/77/collected-separately', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const params = (id = '77') => ({ params: Promise.resolve({ id }) });
const tx = () => m.txs[m.txs.length - 1];
const txWrites = () => m.calls.filter((c) => c.via === 'tx' && /\b(INSERT|UPDATE)\b/.test(c.text));

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  m.calls.length = 0;
  m.txs.length = 0;
  m.failOn = null;
  m.row = ledgerRow();
  m.requireModuleAction.mockReset().mockResolvedValue(USER);
  m.hasTable.mockReset().mockResolvedValue(true);
  m.recordJobAction.mockReset().mockResolvedValue(undefined);
  m.ensureJobActionsTable.mockReset().mockResolvedValue(undefined);
  m.resolveActorName.mockReset().mockResolvedValue('Office Mei');
  m.logActionAudit.mockReset().mockResolvedValue(undefined);
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  return () => errorSpy.mockRestore();
});

describe('POST /api/back-to-back/[id]/collected-separately — acceptance 7', () => {
  it('closes the row SEPARATE in one transaction: cover released, A to Pending QC, B job has no replacement', async () => {
    const res = await POST(req({ note: 'Driver took A back' }), params());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { id: 77, status: 'CLOSED', closedHow: 'SEPARATE', bJobId: 'job-b' } });
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'back-to-back-close', expect.anything());
    expect(m.ensureJobActionsTable).toHaveBeenCalled();
    expect(tx().commit).toHaveBeenCalledTimes(1);
    expect(tx().rollback).not.toHaveBeenCalled();
    // Every write ran on the transaction.
    expect(m.calls.filter((c) => c.via === 'pool' && /\b(INSERT|UPDATE)\b/.test(c.text))).toEqual([]);

    const byText = (re: RegExp) => txWrites().find((c) => re.test(c.text));
    expect(byText(/UPDATE fc_back_to_back/)?.inputs).toMatchObject({ id: 77, how: 'SEPARATE', by: 'Office Mei' });
    expect(byText(/UPDATE fc_replacement_events/)?.inputs).toMatchObject({ cover: A, root: B, st: 'Pending QC' });
    expect(byText(/UPDATE fc_replacement_pool/)?.inputs).toMatchObject({ cover: A, st: 'Pending QC' });
    expect(byText(/UPDATE fc_vehicle_availability/)?.inputs).toMatchObject({ cover: A, st: 'Pending QC' });
    const drop = byText(/replacement_decision = 'NONE'/);
    expect(drop?.inputs.id).toBe('job-b');
    // B stays with GBCR: its custody leg is not closed.
    expect(byText(/fc_vehicle_custody/)).toBeUndefined();

    expect(m.recordJobAction.mock.calls.map(([e]) => e.jobId)).toEqual(['job-r', 'job-b']);
    expect(m.recordJobAction.mock.calls[0][0]).toMatchObject({ action: 'BACK_TO_BACK', actorEmail: 'mei@x.com', actorName: 'Office Mei' });
    expect(String(m.recordJobAction.mock.calls[0][0].detail)).toContain('Driver took A back');
    expect(m.logActionAudit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, email: 'mei@x.com', fullName: 'Office Mei' }),
      expect.objectContaining({ module: 'back-to-back', recordTable: 'fc_back_to_back', recordId: '77' }),
    );
  });

  it('locks B’s job row before the Back-To-Back row (Submit’s order: job row, then ledger row)', async () => {
    await POST(req(), params());
    const texts = m.calls.filter((c) => c.via === 'tx').map((c) => c.text);
    const peek = texts.findIndex((t) => /SELECT b_job_id FROM fc_back_to_back WHERE id = @id/.test(t));
    const jobLock = texts.findIndex((t) => /FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(t));
    const rowLock = texts.findIndex((t) => /FROM fc_back_to_back WITH \(UPDLOCK/.test(t));
    expect(peek).toBe(0);
    expect(texts[peek]).not.toContain('UPDLOCK');
    expect(jobLock).toBeGreaterThan(peek);
    expect(rowLock).toBeGreaterThan(jobLock);
    expect(m.calls.filter((c) => c.via === 'tx')[jobLock].inputs.id).toBe('job-b');
  });

  it('a row with no B job skips the job lock and still closes', async () => {
    m.row = ledgerRow({ b_job_id: null });
    const res = await POST(req(), params());
    expect(res.status).toBe(200);
    expect(m.calls.some((c) => /FROM fc_detailing_jobs WITH/.test(c.text))).toBe(false);
  });

  it('accepts an empty body (note is optional)', async () => {
    const res = await POST(new NextRequest('http://localhost/api/back-to-back/77/collected-separately', { method: 'POST' }), params());
    expect(res.status).toBe(200);
  });
});

describe('POST /api/back-to-back/[id]/collected-separately — refusals', () => {
  it('403 without the back-to-back-close permission; nothing read or written', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(req(), params());
    expect(res.status).toBe(403);
    expect(m.calls).toEqual([]);
    expect(m.txs).toHaveLength(0);
  });

  it.each(['CLOSED', 'UNDONE'])('409 when the row is %s; nothing written, rolled back', async (status) => {
    m.row = ledgerRow({ status });
    const res = await POST(req(), params());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: 'NOT_OPEN' });
    expect(txWrites()).toEqual([]);
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });

  it('404 for an unknown row', async () => {
    m.row = null;
    expect((await POST(req(), params())).status).toBe(404);
    expect(tx().rollback).toHaveBeenCalledTimes(1);
  });

  it.each(['abc', '0', '-3', '1.5'])('400 for a bad id %j without opening a transaction', async (id) => {
    expect((await POST(req(), params(id))).status).toBe(400);
    expect(m.txs).toHaveLength(0);
  });

  it('400 for an invalid body', async () => {
    expect((await POST(req({ note: 'x'.repeat(501) }), params())).status).toBe(400);
    expect((await POST(req({ note: 5 }), params())).status).toBe(400);
    expect(m.txs).toHaveLength(0);
  });

  it('503 BACK_TO_BACK_NOT_SET_UP when the table is missing', async () => {
    m.hasTable.mockResolvedValue(false);
    const res = await POST(req(), params());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'BACK_TO_BACK_NOT_SET_UP' });
    expect(m.txs).toHaveLength(0);
  });

  it('500 and rolled back when a write fails mid-way', async () => {
    m.failOn = /UPDATE fc_replacement_pool/;
    const res = await POST(req(), params());
    expect(res.status).toBe(500);
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });
});
