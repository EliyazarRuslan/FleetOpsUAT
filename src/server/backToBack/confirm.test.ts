import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { backToBackScope } from '@/lib/backToBack/scope';

// ── Fake DB: one transaction + one pool, every query recorded ──────────────────
type Result = { recordset: unknown[]; rowsAffected: number[] };

const h = vi.hoisted(() => ({
  calls: [] as { text: string; inputs: Record<string, unknown>; via: 'tx' | 'pool' }[],
  failOn: null as RegExp | null,
  txs: [] as { begin: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn>; rollback: ReturnType<typeof vi.fn> }[],
  answer: (() => ({ recordset: [], rowsAffected: [1] })) as (text: string, inputs: Record<string, unknown>) => { recordset: unknown[]; rowsAffected: number[] },
  hasTable: vi.fn(),
  scopeForJob: vi.fn(),
  eligible: vi.fn(),
  nextJobRef: vi.fn(),
}));

function makeExec(via: 'tx' | 'pool') {
  return {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(name: string, _type: unknown, value: unknown) {
          inputs[name] = value;
          return r;
        },
        async query(text: string): Promise<Result> {
          h.calls.push({ text, inputs, via });
          if (h.failOn?.test(text)) throw new Error('db down');
          return h.answer(text, inputs);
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
    request = makeExec('tx').request;
    constructor() {
      h.txs.push(this);
    }
  }
  return {
    getPool: vi.fn(async () => makeExec('pool')),
    getReadPool: vi.fn(async () => makeExec('pool')),
    sql: {
      Transaction, MAX: 'MAX',
      NVarChar: type('NVarChar'), VarChar: type('VarChar'), Int: type('Int'), Decimal: type('Decimal'),
      Date: type('Date'), DateTime2: type('DateTime2'),
    },
  };
});
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: h.hasTable }));
vi.mock('@/server/backToBack/jobScope', () => ({ backToBackScopeForJob: h.scopeForJob }));
vi.mock('@/server/backToBack/eligibility', async (orig) => ({
  ...(await orig<typeof import('./eligibility')>()),
  eligibleBackToBackVehicles: h.eligible,
}));
vi.mock('@/server/detailing/jobRef', () => ({ nextJobRef: h.nextJobRef }));

import { confirmBackToBack, type ConfirmBackToBackInput } from './confirm';

// ── Fixtures: R = SNB1234A (back from workshop), A = SKA5678B, B = SKC9012C ───
const R = 'SNB1234A';
const A = 'SKA5678B';
const B = 'SKC9012C';
const REQ = '7b4f3f6e-2a59-4d43-9a63-2f1f8d1f0c11';

const SCOPES = [
  { workshop: 'Borneo Motors', scope: 'Servicing', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', completed: true, collectedAt: '2026-11-30T01:00:00.000Z' },
  { workshop: 'Borneo Motors', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', startedAt: '2026-12-02T00:30:00.000Z', collectedAt: '2026-12-02T01:00:00.000Z' },
];

const JOB = {
  id: 'job-1', vehicle_number: R, replacement_vehicle: A, replacement_vehicle_model: 'Toyota Corolla',
  detail_id: 'CRSVC00042', workshop_scopes: JSON.stringify(SCOPES), company: 'Acme Pte Ltd', username: 'Tan Ah Kow',
  contact_number: '91234567', address: '1 Acme Road', job_type: 'Servicing', job_pic: 'Mei Ling',
  user_email: 'tan@acme.com', job_scope: 'Servicing · Returning of Vehicle', time_slot: '09:00-11:00', remarks: 'R only',
  status: 'READY_RETURN',
};

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair =>
  ({
    workshop: 'Borneo Motors', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ravi Kumar', completed: false,
    unsuccessful: false, mine: true, started: true, collected: true, returned: false, delivered: false,
    replacementKept: false, photos: [], ...over,
  }) as MobileWorkshopPair;

const card = (over: Partial<DetailingCard> = {}): DetailingCard =>
  ({
    id: 'job-1', vehicleNumber: R, detailNo: 'CRSVC00042', timeSlot: '09:00-11:00', status: 'READY_RETURN',
    replacementVehicle: A, replacementDecision: 'NEEDED', replacementReturnDone: false, replacementKeptThisVisit: false,
    isOpenRental: false, company: 'Acme Pte Ltd', jobScope: 'Servicing',
    workshopPairs: [pair({ scope: 'Servicing', seq: 1, completed: true }), pair()],
    ...over,
  }) as DetailingCard;

interface Fixtures {
  job: Record<string, unknown> | null;
  card: DetailingCard | null;
  outcome: string | null;
  openB2B: boolean;
  replayRow: Record<string, unknown> | null;
  lockResult: number;
  vehicleLockResult: number;
  openRoots: string[];
  /** The OPEN row whose B job is this job (a chain), as the DB returns it. */
  chainRow: Record<string, unknown> | null;
}
let fx: Fixtures;

function answer(text: string, inputs: Record<string, unknown>): Result {
  const rows = (recordset: unknown[]): Result => ({ recordset, rowsAffected: [recordset.length || 1] });
  if (/sp_getapplock/.test(text)) {
    return rows([{ result: String(inputs.resource).startsWith('back-to-back:vehicle:') ? fx.vehicleLockResult : fx.lockResult }]);
  }
  if (/client_request_id = @req/.test(text)) return rows(fx.replayRow ? [fx.replayRow] : []);
  if (/SELECT TOP 1 id FROM fc_back_to_back[\s\S]*b_job_id = @jobId/.test(text)) return rows(fx.chainRow ? [{ id: fx.chainRow.id }] : []);
  if (/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/.test(text)) return rows(fx.chainRow ? [fx.chainRow] : []);
  if (/FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(text)) return rows(fx.job ? [fx.job] : []);
  if (/INSERT INTO fc_back_to_back/.test(text)) return rows([{ id: 77 }]);
  if (/MAX\(slot_order\)/.test(text)) return rows([{ next_order: 4 }]);
  if (/SELECT TOP 1 replacement_for FROM fc_replacement_pool/.test(text)) return rows([{ replacement_for: R }]);
  if (/SELECT TOP 1 replacement_info FROM fc_vehicle_availability/.test(text)) return rows([{ replacement_info: `Replacement for ${R}` }]);
  if (/SELECT id, root_vehicle, assigned_at FROM fc_replacement_events/.test(text)) {
    return rows(fx.openRoots.map((root, i) => ({ id: i + 1, root_vehicle: root, assigned_at: null })));
  }
  if (/SELECT TOP 1 id FROM fc_vehicle_custody/.test(text)) return { recordset: [], rowsAffected: [0] };
  if (/INSERT INTO fc_vehicle_custody/.test(text)) return rows([{ id: 55 }]);
  return { recordset: [], rowsAffected: [1] };
}

const input = (over: Partial<ConfirmBackToBackInput> = {}): ConfirmBackToBackInput => ({
  jobId: 'job-1',
  caller: { mobileUserId: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar', displayName: 'Ravi Kumar' },
  plate: 'skc 9012c',
  reason: 'NOT_ON_SITE',
  reasonText: null,
  remark: 'Customer at lobby',
  photoUrl: '/uploads/b2b/1.jpg',
  gps: { lat: 1.3521, lng: 103.8198 },
  clientRequestId: REQ,
  ...over,
});

const txCalls = () => h.calls.filter((c) => c.via === 'tx');
const writesInTx = () => txCalls().filter((c) => /\b(INSERT|UPDATE)\b/.test(c.text) && !/sp_getapplock/.test(c.text));
const one = (re: RegExp) => {
  const found = txCalls().filter((c) => re.test(c.text));
  expect(found).toHaveLength(1);
  return found[0];
};
const tx = () => h.txs[h.txs.length - 1];

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.calls.length = 0;
  h.txs.length = 0;
  h.failOn = null;
  h.answer = answer;
  fx = { job: { ...JOB }, card: card(), outcome: null, openB2B: false, replayRow: null, lockResult: 0, vehicleLockResult: 0, openRoots: [B], chainRow: null };
  h.hasTable.mockReset().mockResolvedValue(true);
  h.scopeForJob.mockReset().mockImplementation(async () =>
    fx.card
      ? { found: true, card: fx.card, scope: backToBackScope(fx.card, { hasOpenBackToBack: fx.openB2B, vehicleOutcome: fx.outcome as never }) }
      : { found: false },
  );
  h.eligible.mockReset().mockResolvedValue({
    customerCode: 'C001', company: 'Acme Pte Ltd', source: 'agreements',
    vehicles: [{ plate: B, storedPlate: B, model: 'Toyota Hiace', agreementNo: 'AG-1' }],
  });
  h.nextJobRef.mockReset().mockResolvedValue('CRSVC00099');
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

describe('confirmBackToBack — acceptance 1 (happy path)', () => {
  it('writes everything in one transaction and returns the ledger id, the B job and the writes', async () => {
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error(`refused ${res.code}`);
    expect(res.id).toBe(77);
    expect(res.bJobId).toMatch(/^c[0-9a-z]+[0-9a-f]{16}$/);
    expect(res.replayed).toBe(false);
    expect(res.actualVehicle).toBe(B);
    expect(h.txs).toHaveLength(1);
    expect(tx().begin).toHaveBeenCalledTimes(1);
    expect(tx().commit).toHaveBeenCalledTimes(1);
    expect(tx().rollback).not.toHaveBeenCalled();
    // Every data write ran on the transaction, none on the pool.
    expect(h.calls.filter((c) => c.via === 'pool' && /\b(INSERT|UPDATE)\b/.test(c.text) && !/CREATE TABLE/.test(c.text))).toEqual([]);

    expect(res.writes.map((w) => w.kind)).toEqual([
      'LEDGER_ROW_INSERTED',
      'SOURCE_VISIT_RETURNED',
      'B_JOB_CREATED',
      'DISPATCH_CREATED',
      'COVER_EVENT_CLOSED',
      'COVER_EVENT_OPENED',
      'POOL_REPOINTED',
      'AVAILABILITY_REPOINTED',
      'CUSTODY_OPENED',
      'HISTORY_RECORDED',
      'HISTORY_RECORDED',
      'HISTORY_RECORDED',
    ]);
  });

  it('locks the job, then re-checks scope and eligibility inside the transaction', async () => {
    await confirmBackToBack(input());
    const texts = txCalls().map((c) => c.text);
    const lockAt = texts.findIndex((t) => /sp_getapplock/.test(t));
    const rowLockAt = texts.findIndex((t) => /FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(t));
    const firstWrite = texts.findIndex((t) => /INSERT INTO fc_back_to_back/.test(t));
    expect(lockAt).toBe(0);
    expect(txCalls()[0].inputs.resource).toBe('back-to-back:job-1');
    expect(rowLockAt).toBeGreaterThan(lockAt);
    expect(firstWrite).toBeGreaterThan(rowLockAt);
    // Both re-checks were handed the transaction, not the read pool.
    const txExec = h.scopeForJob.mock.calls[0][2];
    expect(txExec).toBe(tx());
    expect(h.scopeForJob.mock.calls[0].slice(0, 2)).toEqual(['job-1', { email: 'ravi@x.com', fullName: 'Ravi Kumar' }]);
    expect(h.eligible).toHaveBeenCalledWith('job-1', tx());
  });

  it('takes the per-vehicle lock on B (normalised) after the scope check and before the eligibility re-check', async () => {
    let locksAtEligibility: unknown[] = [];
    h.eligible.mockImplementation(async () => {
      locksAtEligibility = txCalls().filter((c) => /sp_getapplock/.test(c.text)).map((c) => c.inputs.resource);
      return { customerCode: 'C001', company: 'Acme Pte Ltd', source: 'agreements', vehicles: [{ plate: B, storedPlate: B, model: null, agreementNo: null }] };
    });
    await confirmBackToBack(input({ plate: ' skc 9012c ' }));
    expect(locksAtEligibility).toEqual(['back-to-back:job-1', `back-to-back:vehicle:${B}`]);
    const vehicleLock = txCalls().find((c) => c.inputs.resource === `back-to-back:vehicle:${B}`);
    expect(vehicleLock?.text).toContain("@LockOwner='Transaction'");
    expect(h.scopeForJob.mock.invocationCallOrder[0]).toBeLessThan(h.eligible.mock.invocationCallOrder[0]);
  });

  it('409 BUSY when another confirm holds B', async () => {
    fx.vehicleLockResult = -1;
    expect(await confirmBackToBack(input())).toMatchObject({ ok: false, status: 409, code: 'BUSY' });
    expect(h.eligible).not.toHaveBeenCalled();
    expect(writesInTx()).toEqual([]);
  });

  it('dispatches B’s job to this CCR in the transaction (so it shows in their assignments)', async () => {
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error('refused');
    const c = one(/fc_mobile_dispatches/);
    expect(c.text).toMatch(/UPDATE fc_mobile_dispatches/);
    expect(c.text).toMatch(/IF @@ROWCOUNT = 0/);
    expect(c.text).toMatch(/INSERT INTO fc_mobile_dispatches/);
    expect(c.text).toContain("'DISPATCHED'");
    expect(c.inputs).toMatchObject({ caseType: 'DETAILING', caseId: res.bJobId, user: 'mu-1' });
    expect(String(c.inputs.dispatchId).length).toBeGreaterThan(10);
    expect(res.writes.find((w) => w.kind === 'DISPATCH_CREATED')).toMatchObject({
      table: 'fc_mobile_dispatches', caseType: 'DETAILING', caseId: res.bJobId, mobileUserId: 'mu-1',
    });
  });

  it('writes B with its stored spelling; the spacing-free form is only for matching', async () => {
    h.eligible.mockResolvedValue({
      customerCode: 'C001', company: 'Acme Pte Ltd', source: 'agreements',
      vehicles: [{ plate: B, storedPlate: 'SKC 9012C', model: 'Toyota Hiace', agreementNo: 'AG-1' }],
    });
    const res = await confirmBackToBack(input({ plate: 'skc9012c' }));
    if (!res.ok) throw new Error('refused');
    expect(one(/INSERT INTO fc_back_to_back/).inputs.actualVehicle).toBe('SKC 9012C');
    expect(one(/INSERT INTO fc_detailing_jobs/).inputs.veh).toBe('SKC 9012C');
    expect(one(/INSERT INTO fc_replacement_events/).inputs.root).toBe('SKC 9012C');
    expect(one(/INSERT INTO fc_vehicle_custody/).inputs.veh).toBe('SKC 9012C');
    expect(res.effects?.actualVehicle).toBe('SKC 9012C');
    expect(txCalls().find((c) => String(c.inputs.resource).startsWith('back-to-back:vehicle:'))?.inputs.resource)
      .toBe(`back-to-back:vehicle:${B}`);
  });

  it.each([
    ['the job company first', { job: 'Job Co' }, 'Job Co'],
    ['then the customer name from eligibility', { job: '  ', elig: 'Elig Co' }, 'Elig Co'],
    ['then the customer code', { job: '', elig: '', code: 'C001' }, 'C001'],
    ['then "Unknown customer"', { job: null, elig: '', code: null }, 'Unknown customer'],
    ['clipped to 200 characters', { job: 'x'.repeat(250) }, 'x'.repeat(200)],
  ])('company: %s', async (_label, p: { job?: string | null; elig?: string; code?: string | null }, expected) => {
    fx.job = { ...JOB, company: p.job };
    h.eligible.mockResolvedValue({
      customerCode: p.code === undefined ? 'C001' : p.code, company: p.elig ?? 'Elig Co', source: 'agreements',
      vehicles: [{ plate: B, storedPlate: B, model: null, agreementNo: null }],
    });
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error(`refused ${res.code}`);
    expect(one(/INSERT INTO fc_back_to_back/).inputs.company).toBe(expected);
    expect(res.effects?.company).toBe(expected);
  });

  it('carries the major-job claim to the after-commit effects', async () => {
    const res = await confirmBackToBack(input({ majorJobClaim: 'TIER_12', numberOfDetail: 2 }));
    if (!res.ok) throw new Error('refused');
    expect(res.effects).toMatchObject({ majorJobClaim: 'TIER_12', numberOfDetail: 2 });
    const plain = await confirmBackToBack(input());
    if (!plain.ok) throw new Error('refused');
    expect(plain.effects).toMatchObject({ majorJobClaim: null, numberOfDetail: null });
  });

  it('inserts an OPEN ledger row with planned = A and actual = B', async () => {
    const res = await confirmBackToBack(input());
    const c = one(/INSERT INTO fc_back_to_back/);
    expect(c.text).toMatch(/'OPEN'/);
    expect(c.inputs).toMatchObject({
      sourceJobId: 'job-1', sourcePairSeq: 2, customerVehicle: R, plannedVehicle: A, actualVehicle: B,
      customerCode: 'C001', company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE', reasonText: null,
      remark: 'Customer at lobby', photoUrl: '/uploads/b2b/1.jpg', gpsLat: 1.3521, gpsLng: 103.8198,
      createdBy: 'mu-1', createdByName: 'Ravi Kumar', clientRequestId: REQ,
    });
    expect(c.inputs.bJobId).toBe(res.ok ? res.bJobId : null);
  });

  it('stamps R’s return visit: returned, replacement kept, Back-To-Back id, trip claimed once', async () => {
    const res = await confirmBackToBack(input());
    const c = one(/UPDATE fc_detailing_jobs SET workshop_scopes = @scopes/);
    expect(c.inputs.id).toBe('job-1');
    const pairs = JSON.parse(String(c.inputs.scopes)) as Record<string, unknown>[];
    expect(pairs[0]).toEqual(SCOPES[0]);
    expect(pairs[1]).toMatchObject({
      scope: 'Returning of Vehicle', returnedBy: 'Ravi Kumar', replacementKeptBy: 'Ravi Kumar', backToBackId: 77,
    });
    expect(String(pairs[1].returnedAt)).toMatch(/Z$/);
    expect(pairs[1].replacementKeptAt).toBe(pairs[1].returnedAt);
    expect(pairs[1].incentiveClaimedAt).toBe(pairs[1].returnedAt);
    if (!res.ok) throw new Error('refused');
    expect(res.effects).toMatchObject({ sourceJobId: 'job-1', visitSeq: 2, claimVisit: true, returnedScope: 'Returning of Vehicle' });
  });

  it('creates B’s job: customer facts copied from R’s job, A as replacement, Wait list, In progress, collected by this CCR', async () => {
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error('refused');
    const c = one(/INSERT INTO fc_detailing_jobs/);
    expect(c.text).toContain("'WAITLIST'");
    // Its visit is open (B in the CCR's hands): IN_PROGRESS; finishing the
    // visit moves it to WORKSHOP through the existing scope-completed rule.
    expect(c.text).toContain("'IN_PROGRESS'");
    expect(c.text).not.toContain("'WORKSHOP'");
    expect(c.inputs).toMatchObject({
      id: res.bJobId, order: 4, veh: B, model: 'Toyota Hiace', replVeh: A, replModel: 'Toyota Corolla',
      rdec: 'NEEDED', company: 'Acme Pte Ltd', username: 'Tan Ah Kow', contact: '91234567', address: '1 Acme Road',
      jobType: 'Servicing', pic: 'Mei Ling', userEmail: 'tan@acme.com', jobScope: 'Servicing',
      detailId: 'CRSVC00099',
    });
    // B goes to GBCR, not a workshop: no send_to_workshop, so no workshop sync.
    expect(c.text).not.toContain('send_to_workshop');
    expect(c.inputs).not.toHaveProperty('workshop');
    expect(String(c.inputs.date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(c.inputs.remarks)).toContain(R);
    const pairs = JSON.parse(String(c.inputs.scopes)) as Record<string, unknown>[];
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      workshop: '', scope: 'Servicing', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com',
      startedBy: 'Ravi Kumar', collectedBy: 'Ravi Kumar',
    });
    expect(pairs[0].collectedAt).toBe(pairs[0].startedAt);
    expect(pairs[0].dispatchedAt).toBe(pairs[0].startedAt);
    // One trip for the Back-To-Back visit: R's return claimed it; B's visit is pre-claimed.
    expect(pairs[0].incentiveClaimedAt).toBe(pairs[0].startedAt);
    expect(pairs[0]).not.toHaveProperty('returnedAt');
  });

  it('moves the cover “A covers R” to “A covers B” with pool and availability re-pointed', async () => {
    await confirmBackToBack(input());
    const closed = one(/UPDATE fc_replacement_events\s+SET released_at = GETDATE\(\), released_by = @by, released_status = @st\s+WHERE covering_vehicle = @cover AND root_vehicle = @root/);
    expect(closed.inputs).toMatchObject({ cover: A, root: R, by: 'Ravi Kumar', st: 'Back-To-Back' });
    const opened = one(/INSERT INTO fc_replacement_events/);
    expect(opened.inputs).toMatchObject({ root: B, cover: A, repl: null, source: 'BACK_TO_BACK', by: 'Ravi Kumar' });
    expect(String(opened.inputs.reason)).toBe(`OTHER: Back-To-Back from ${R}`);
    const pool = one(/UPDATE fc_replacement_pool/);
    expect(pool.inputs).toMatchObject({ cover: A, primary: B });
    const avail = one(/UPDATE fc_vehicle_availability/);
    expect(avail.inputs).toMatchObject({ cover: A, info: `Replacement for ${B}` });
  });

  it('keeps the earliest root as the pool primary when A also covers another car', async () => {
    fx.openRoots = ['SXX1111X', B];
    const res = await confirmBackToBack(input());
    expect(one(/UPDATE fc_replacement_pool/).inputs.primary).toBe('SXX1111X');
    expect(one(/UPDATE fc_vehicle_availability/).inputs.info).toBe(`Replacement for SXX1111X, ${B}`);
    if (!res.ok) throw new Error('refused');
    expect(res.writes.find((w) => w.kind === 'POOL_REPOINTED')).toMatchObject({ vehicle: A, before: R, after: 'SXX1111X' });
  });

  it('opens a custody leg for B on B’s job, driven by this CCR', async () => {
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error('refused');
    const c = one(/INSERT INTO fc_vehicle_custody/);
    expect(c.inputs).toMatchObject({ veh: B, driver: 'Ravi Kumar', uid: 'mu-1', job: res.bJobId, purpose: 'BACK_TO_BACK' });
  });

  it('writes History on both jobs inside the transaction', async () => {
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error('refused');
    const rows = txCalls().filter((c) => /INSERT INTO fc_detailing_job_actions/.test(c.text)).map((c) => c.inputs);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ jobId: 'job-1', action: 'BACK_TO_BACK', email: 'ravi@x.com', name: 'Ravi Kumar' });
    expect(String(rows[0].reason)).toContain(B);
    expect(String(rows[0].detail)).toContain('Replacement vehicle not on site');
    expect(rows[1]).toMatchObject({ jobId: res.bJobId, action: 'JOB_CREATED' });
    expect(rows[2]).toMatchObject({ jobId: res.bJobId, action: 'BACK_TO_BACK' });
    expect(String(rows[2].reason)).toContain(A);
  });

  it('still confirms when the job ref cannot be minted (the ref is filled in at dispatch)', async () => {
    h.nextJobRef.mockRejectedValue(new Error('sequence down'));
    const res = await confirmBackToBack(input());
    expect(res.ok).toBe(true);
    expect(one(/INSERT INTO fc_detailing_jobs/).inputs.detailId).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe('confirmBackToBack — acceptance 2 (scope refused, nothing written)', () => {
  it.each([
    ['a non-return visit', () => { fx.card = card({ workshopPairs: [pair({ scope: 'Servicing', seq: 1 })] }); }, 409, 'NOT_RETURN_VISIT'],
    ['a rental job', () => { fx.card = card({ isOpenRental: true }); }, 403, 'RENTAL_JOB'],
    ['a breakdown-form job', () => { fx.card = card({ timeSlot: 'BREAKDOWN' }); fx.outcome = 'RETURNED'; }, 403, 'BREAKDOWN_FORM_JOB'],
    ['a job not Ready To Return', () => { fx.card = card({ status: 'WORKSHOP' }); }, 409, 'NOT_READY_RETURN'],
    ['a visit not collected yet', () => { fx.card = card({ workshopPairs: [pair({ collected: false })] }); }, 409, 'NOT_COLLECTED'],
    ['a job with an open Back-To-Back', () => { fx.openB2B = true; }, 409, 'OPEN_BACK_TO_BACK'],
  ])('refuses %s', async (_label, arrange, status, code) => {
    arrange();
    const res = await confirmBackToBack(input());
    expect(res).toMatchObject({ ok: false, status, code });
    expect(writesInTx()).toEqual([]);
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
    expect(h.eligible).not.toHaveBeenCalled();
  });

  it('404 when the job is gone', async () => {
    fx.job = null;
    expect(await confirmBackToBack(input())).toMatchObject({ ok: false, status: 404, code: 'JOB_NOT_FOUND' });
    expect(writesInTx()).toEqual([]);
  });
});

describe('confirmBackToBack — acceptance 5 (B not eligible)', () => {
  it('422 NOT_ELIGIBLE for another customer’s car, nothing written', async () => {
    const res = await confirmBackToBack(input({ plate: 'SZZ9999Z' }));
    expect(res).toMatchObject({ ok: false, status: 422, code: 'NOT_ELIGIBLE' });
    expect(writesInTx()).toEqual([]);
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
  });
});

describe('confirmBackToBack — atomicity', () => {
  it.each([
    /INSERT INTO fc_vehicle_custody/,
    /INSERT INTO fc_replacement_events/,
    /INSERT INTO fc_detailing_job_actions/,
  ])('rolls back and commits nothing when a write fails mid-way (%s)', async (re) => {
    h.failOn = re;
    await expect(confirmBackToBack(input())).rejects.toThrow('db down');
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
  });

  it('409 BUSY when the job lock is held', async () => {
    fx.lockResult = -1;
    expect(await confirmBackToBack(input())).toMatchObject({ ok: false, status: 409, code: 'BUSY' });
    expect(writesInTx()).toEqual([]);
    expect(tx().rollback).toHaveBeenCalledTimes(1);
  });
});

describe('confirmBackToBack — idempotency', () => {
  it('a replay with the same clientRequestId returns the same result and writes nothing', async () => {
    fx.replayRow = { id: 77, source_job_id: 'job-1', b_job_id: 'cprevjob', actual_vehicle: 'SGB7777Z' };
    const res = await confirmBackToBack(input());
    // The stored B plate, whatever plate the retry carries.
    expect(res).toMatchObject({ ok: true, id: 77, bJobId: 'cprevjob', actualVehicle: 'SGB7777Z', replayed: true, writes: [], effects: null });
    expect(writesInTx()).toEqual([]);
    expect(h.scopeForJob).not.toHaveBeenCalled();
    const lookup = one(/client_request_id = @req/);
    expect(lookup.inputs).toMatchObject({ user: 'mu-1', req: REQ });
  });

  it('409 when the clientRequestId was used for another job', async () => {
    fx.replayRow = { id: 77, source_job_id: 'job-9', b_job_id: 'cprevjob' };
    expect(await confirmBackToBack(input())).toMatchObject({ ok: false, status: 409, code: 'REQUEST_ID_REUSED' });
    expect(writesInTx()).toEqual([]);
  });
});

describe('confirmBackToBack — feature switch', () => {
  it('503 BACK_TO_BACK_NOT_SET_UP without the table; no transaction is opened', async () => {
    h.hasTable.mockResolvedValue(false);
    expect(await confirmBackToBack(input())).toMatchObject({ ok: false, status: 503, code: 'BACK_TO_BACK_NOT_SET_UP' });
    expect(h.txs).toHaveLength(0);
  });
});

describe('confirmBackToBack — chain (B’s own return becomes the next Back-To-Back)', () => {
  // This job (job-1) is the B job of row 70: R2 = its vehicle (the earlier B),
  // A still owed; the CCR now hands R2 back and collects C (= B fixture).
  const chainRow = (over: Record<string, unknown> = {}) => ({
    id: 70, source_job_id: 'job-r', source_pair_seq: 2, b_job_id: 'job-1', customer_vehicle: 'SNA0001A',
    planned_vehicle: A, actual_vehicle: R, customer_code: 'C001', company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE',
    reason_text: null, remark: null, photo_url: null, gps_lat: null, gps_lng: null,
    created_by_mobile_user_id: 'mu-1', created_by_name: 'Ravi Kumar', created_at: '2026-12-01T10:00:00.000',
    status: 'OPEN', closed_how: null, closed_at: null, closed_by: null, chain_root_id: null,
    undone_at: null, undone_by: null, undo_reason: null, ...over,
  });

  it('closes the old row CHAINED, sets chain_root_id, moves the cover to “A covers C”, hands the earlier B back', async () => {
    fx.chainRow = chainRow();
    const res = await confirmBackToBack(input());
    if (!res.ok) throw new Error(`refused ${res.code}`);
    expect(tx().commit).toHaveBeenCalledTimes(1);

    const lookup = one(/SELECT TOP 1 id FROM fc_back_to_back[\s\S]*b_job_id = @jobId/);
    expect(lookup.inputs.jobId).toBe('job-1');
    expect(one(/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/).inputs.id).toBe(70);

    expect(one(/INSERT INTO fc_back_to_back/).inputs).toMatchObject({ chainRootId: 70, customerVehicle: R, plannedVehicle: A, actualVehicle: B });
    expect(one(/UPDATE fc_back_to_back/).inputs).toMatchObject({ id: 70, how: 'CHAINED', by: 'Ravi Kumar' });

    // Cover: the confirm's own repoint from the current root (this job's vehicle) to C.
    const closed = one(/UPDATE fc_replacement_events\s+SET released_at = GETDATE\(\), released_by = @by, released_status = @st\s+WHERE covering_vehicle = @cover AND root_vehicle = @root/);
    expect(closed.inputs).toMatchObject({ cover: A, root: R });
    expect(one(/INSERT INTO fc_replacement_events/).inputs).toMatchObject({ root: B, cover: A });

    // The earlier B (R here) goes back to the customer: its custody leg on this job closes.
    expect(one(/UPDATE fc_vehicle_custody/).inputs).toMatchObject({ veh: R, job: 'job-1', notes: 'Delivered to customer' });

    expect(res.writes.map((w) => w.kind)).toEqual([
      'LEDGER_ROW_INSERTED',
      'LEDGER_ROW_CLOSED',
      'CUSTODY_CLOSED',
      'HISTORY_RECORDED',
      'SOURCE_VISIT_RETURNED',
      'B_JOB_CREATED',
      'DISPATCH_CREATED',
      'COVER_EVENT_CLOSED',
      'COVER_EVENT_OPENED',
      'POOL_REPOINTED',
      'AVAILABILITY_REPOINTED',
      'CUSTODY_OPENED',
      'HISTORY_RECORDED',
      'HISTORY_RECORDED',
      'HISTORY_RECORDED',
    ]);
    const firstJobLine = txCalls().filter((c) => /INSERT INTO fc_detailing_job_actions/.test(c.text))[0].inputs;
    expect(firstJobLine).toMatchObject({ jobId: 'job-r', action: 'BACK_TO_BACK' });
    expect(String(firstJobLine.reason)).toContain(B);
  });

  it('keeps the chain root of a longer chain', async () => {
    fx.chainRow = chainRow({ chain_root_id: 50 });
    const res = await confirmBackToBack(input());
    expect(res.ok).toBe(true);
    expect(one(/INSERT INTO fc_back_to_back/).inputs.chainRootId).toBe(50);
  });

  it('a first Back-To-Back has no chain root and closes no row', async () => {
    const res = await confirmBackToBack(input());
    expect(res.ok).toBe(true);
    expect(one(/INSERT INTO fc_back_to_back/).inputs.chainRootId).toBeNull();
    expect(txCalls().filter((c) => /UPDATE fc_back_to_back|UPDATE fc_vehicle_custody/.test(c.text))).toEqual([]);
  });

  it('rolls back the whole chain when closing the old row fails', async () => {
    fx.chainRow = chainRow();
    h.failOn = /UPDATE fc_back_to_back/;
    await expect(confirmBackToBack(input())).rejects.toThrow('db down');
    expect(tx().commit).not.toHaveBeenCalled();
    expect(tx().rollback).toHaveBeenCalledTimes(1);
  });
});
