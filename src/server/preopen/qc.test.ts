import { beforeEach, describe, expect, it, vi } from 'vitest';
import { statusAfterActions } from '@/lib/preopen/lifecycle';
import { callsMatching, db, onSql, resetDb } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  detail: vi.fn(),
  render: vi.fn(),
}));

vi.mock('@/lib/db', async () => (await import('../damageBilling/__fixtures__/fakeDb')).dbModule);
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('./detail', () => ({ getCheckDetail: m.detail }));
vi.mock('./qcPdfStore', () => ({ renderAndStoreQc: m.render }));

import { getPool } from '@/lib/db';
import { PreopenError } from './errors';
import { failQc, signQc } from './qc';

const CHECK_ID = '6f1c1d1e-0000-4000-8000-000000000001';
const RV = '0x00000000000007D1';
const STALE = '0x00000000000007D0';
const PDF_URL = `/uploads/preopen-qc/${CHECK_ID}/0b7c2f4e-1111-4222-8333-444455556666.pdf`;
const QC_LEAD = { userId: 9, email: 'qc@example.com', fullName: 'Quinn Lead' };

const LOCKED_HEADER = /FROM fc_preopen_checks c WITH \(UPDLOCK, HOLDLOCK\)/;
const HEADER = /FROM fc_preopen_checks c/;
const ACTIONS = /FROM fc_preopen_actions a/;
const INSERT_ACTION = /INSERT INTO fc_preopen_actions/;
const UPDATE_ACTION = /UPDATE fc_preopen_actions/;
const UPDATE_CHECK = /UPDATE fc_preopen_checks/;
const EVENT = /INSERT INTO fc_preopen_events/;
const WRITES = /INSERT|UPDATE/;

const headerRow = (over: Record<string, unknown> = {}) => ({
  id: CHECK_ID, ref: 'POC-2026-00012', voucher_id: 42, condition_id: 'cond-1', vehicle_number: 'SBZ1234A',
  status: 'READY_FOR_QC', submitted_by: 'mu-7', submitted_by_name: 'Field Ong', submitted_at: new Date('2026-11-04T09:30:00Z'),
  qc_signed_by_user_id: null, qc_signed_by_name: null, qc_signed_at: null, qc_note: null, qc_pdf_url: null,
  suggested_status: null, confirmed_status: null, consumed_by_kind: null, consumed_ref: null, consumed_at: null,
  lapsed_at: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: new Date('2026-11-04T10:00:00Z'),
  row_version: RV, ...over,
});

const VERIFIED = {
  status: 'DONE', done_note: 'Replaced', done_by_user_id: 5, done_by_name: 'Cee Cee', done_at: new Date('2026-11-04T11:00:00Z'),
  verified_by_user_id: QC_LEAD.userId, verified_by_name: 'Quinn Lead', verified_at: new Date('2026-11-04T12:00:00Z'),
};

const actionRow = (over: Record<string, unknown> = {}) => ({
  id: 'a-1', check_id: CHECK_ID, source: 'DERIVED', category: 'KIT', label: 'Jack missing', field_ref: 'field:kit.jack',
  mark_ids: '[]', status: 'OPEN', assignee_note: null, done_note: null, waive_reason: null,
  done_by_user_id: null, done_by_name: null, done_at: null,
  verified_by_user_id: null, verified_by_name: null, verified_at: null, workshop_job_id: null, sort: 0,
  created_by_user_id: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: null,
  ...over,
});

/** The precheck view (camelCase), as getCheckDetail returns it. */
const detailOf = (over: Record<string, unknown> = {}) => ({
  id: CHECK_ID, ref: 'POC-2026-00012', vehicleNumber: 'SBZ1234A', status: 'READY_FOR_QC', rowVersion: RV,
  submittedByName: 'Field Ong', submittedAt: '2026-11-04T09:30:00.000Z', formSections: [], stage1: null,
  actions: [{ id: 'a-1', status: 'DONE', doneBy: 5, verifiedBy: QC_LEAD.userId, verifiedAt: '2026-11-04T12:00:00.000Z' }],
  ...over,
});

function given(header: Record<string, unknown>, actions: Record<string, unknown>[]): void {
  onSql(HEADER, [headerRow(header)]);
  onSql(ACTIONS, actions.map((a) => actionRow(a)));
}

const kinds = (): unknown[] => callsMatching(EVENT).map((c) => c.inputs.kind);
const wrote = (): boolean => db.calls.some((c) => WRITES.test(c.sql));
const firstIndex = (re: RegExp): number => db.calls.findIndex((c) => re.test(c.sql));

async function rejects(p: Promise<unknown>, code: string): Promise<PreopenError> {
  const error = await p.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(PreopenError);
  expect((error as PreopenError).code).toBe(code);
  return error as PreopenError;
}

let pool: Awaited<ReturnType<typeof getPool>>;
let beginsAtRender: number | null;

beforeEach(async () => {
  vi.clearAllMocks();
  resetDb();
  beginsAtRender = null;
  m.hasSchema.mockResolvedValue(true);
  m.detail.mockImplementation(async (_pool: unknown, id: string) => ({ id, fresh: true }));
  m.render.mockImplementation(async () => {
    beginsAtRender = db.begins;
    return PDF_URL;
  });
  pool = await getPool();
});

const PASS = { outcome: 'PASS' as const, rowVersion: RV };

describe('signQc (PASS)', () => {
  it('renders the PDF outside the transaction, then signs under the lock: QC_PASSED, signer, PDF url, Available, event QC_PASS', async () => {
    const precheck = detailOf();
    m.detail.mockResolvedValueOnce(precheck);
    given({}, [VERIFIED]);
    const view = await signQc(pool as never, CHECK_ID, PASS, QC_LEAD);

    expect(m.render).toHaveBeenCalledTimes(1);
    const [renderId, input] = m.render.mock.calls[0];
    expect(renderId).toBe(CHECK_ID);
    expect(input.detail).toBe(precheck);
    expect(input.signer.name).toBe('Quinn Lead');
    expect(Number.isNaN(Date.parse(input.signer.signedAt))).toBe(false);
    expect(beginsAtRender).toBe(0);

    const update = callsMatching(UPDATE_CHECK)[0];
    expect(update.tx).toBe(true);
    expect(update.sql).toMatch(/status = 'QC_PASSED'/);
    expect(update.sql).toMatch(/suggested_status = 'Available'/);
    expect(update.inputs).toMatchObject({ id: CHECK_ID, user_id: QC_LEAD.userId, pdf_url: PDF_URL });
    // The stored sign time is the database clock, never an app-side parameter.
    expect(update.sql).toMatch(/qc_signed_at = GETDATE\(\)/);
    expect(update.inputs).not.toHaveProperty('signed_at');

    expect(kinds()).toEqual(['QC_PASS']);
    const event = callsMatching(EVENT)[0];
    expect(event.tx).toBe(true);
    expect(event.inputs).toMatchObject({
      from_value: 'READY_FOR_QC', to_value: 'QC_PASSED', note: 'Quinn Lead', actor_user_id: QC_LEAD.userId,
    });
    expect(db.commits).toBe(1);
    expect(view).toEqual({ id: CHECK_ID, fresh: true });
    expect(m.detail).toHaveBeenLastCalledWith(pool, CHECK_ID);
  });

  it('takes the check lock before reading actions, and writes the check before the event', async () => {
    m.detail.mockResolvedValueOnce(detailOf());
    given({}, [VERIFIED]);
    await signQc(pool as never, CHECK_ID, PASS, QC_LEAD);
    const lock = firstIndex(LOCKED_HEADER);
    expect(db.calls[lock].tx).toBe(true);
    expect(lock).toBeLessThan(db.calls.findIndex((c) => c.tx && ACTIONS.test(c.sql)));
    expect(firstIndex(UPDATE_CHECK)).toBeLessThan(firstIndex(EVENT));
  });

  it('signs as the email when the full name is blank', async () => {
    m.detail.mockResolvedValueOnce(detailOf());
    given({}, [VERIFIED]);
    await signQc(pool as never, CHECK_ID, PASS, { ...QC_LEAD, fullName: '   ' });
    expect(m.render.mock.calls[0][1].signer.name).toBe('qc@example.com');
    expect(callsMatching(EVENT)[0].inputs.note).toBe('qc@example.com');
  });

  it('a stale version is a CONFLICT before any render or transaction', async () => {
    m.detail.mockResolvedValueOnce(detailOf({ rowVersion: STALE }));
    await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'CONFLICT');
    expect(m.render).not.toHaveBeenCalled();
    expect(db.begins).toBe(0);
  });

  it('refuses a check that is not ready (BAD_STATUS with the reason), before rendering', async () => {
    m.detail.mockResolvedValueOnce(detailOf({ status: 'IN_PREP' }));
    const notReady = await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'BAD_STATUS');
    expect(notReady.message).toBe('Not ready for QC');
    m.detail.mockResolvedValueOnce(detailOf({ actions: [{ id: 'a-1', status: 'DONE', doneBy: 5, verifiedBy: null, verifiedAt: null }] }));
    const unverified = await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'BAD_STATUS');
    expect(unverified.message).toBe('1 actions not verified');
    expect(m.render).not.toHaveBeenCalled();
    expect(db.begins).toBe(0);
  });

  it('a version that moved after the render is a CONFLICT, rolled back, nothing written (the PDF is an orphan)', async () => {
    m.detail.mockResolvedValueOnce(detailOf());
    given({}, [VERIFIED]);
    onSql(LOCKED_HEADER, [headerRow({ row_version: '0x00000000000007D2' })]);
    await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'CONFLICT');
    expect(m.render).toHaveBeenCalledTimes(1);
    expect(db.rollbacks).toBe(1);
    expect(wrote()).toBe(false);
  });

  it('re-checks the sign state on the actions read under the lock', async () => {
    m.detail.mockResolvedValueOnce(detailOf());
    given({}, [{ ...VERIFIED, verified_by_user_id: null, verified_at: null }]);
    await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'BAD_STATUS');
    expect(wrote()).toBe(false);
    expect(db.rollbacks).toBe(1);
  });

  it('refuses a check whose action was verified by its own doer (owner decision Q5, defence in depth)', async () => {
    m.detail.mockResolvedValueOnce(detailOf());
    given({}, [{ ...VERIFIED, done_by_user_id: QC_LEAD.userId }]);
    const error = await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'SELF_VERIFY');
    expect(error.status).toBe(409);
    expect(error.message).toBe('Another QC Lead must verify an action you completed');
    expect(wrote()).toBe(false);
  });

  it('answers NOT_READY when the schema is absent, before any read or render', async () => {
    m.hasSchema.mockResolvedValue(false);
    await rejects(signQc(pool as never, CHECK_ID, PASS, QC_LEAD), 'NOT_READY');
    expect(m.detail).not.toHaveBeenCalled();
    expect(m.render).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it('refuses a bad body with INVALID before any read', async () => {
    await rejects(signQc(pool as never, CHECK_ID, { outcome: 'PASS', rowVersion: 'bad' } as never, QC_LEAD), 'INVALID');
    expect(m.detail).not.toHaveBeenCalled();
  });
});

const FAIL = {
  outcome: 'FAIL' as const,
  rowVersion: RV,
  note: '  Spare tyre still flat after prep  ',
  actions: [{ category: 'TYRES' as const, label: ' Inflate spare ' }, { category: 'INTERIOR' as const, label: 'Vacuum boot' }],
};

describe('failQc (FAIL)', () => {
  it('in one transaction: QC actions OPEN after the last sort, verification cleared, QC_FAILED + note, event QC_FAIL', async () => {
    given({}, [{ id: 'a-1', sort: 0, ...VERIFIED }, { id: 'a-2', sort: 4, ...VERIFIED }]);
    const view = await failQc(pool as never, CHECK_ID, FAIL, QC_LEAD);

    const inserts = callsMatching(INSERT_ACTION);
    expect(inserts).toHaveLength(2);
    expect(inserts.every((c) => c.tx && /'OPEN'/.test(c.sql))).toBe(true);
    expect(inserts[0].inputs).toMatchObject({
      check_id: CHECK_ID, source: 'QC', category: 'TYRES', label: 'Inflate spare', sort: 5, created_by: QC_LEAD.userId,
    });
    expect(inserts[1].inputs).toMatchObject({ source: 'QC', category: 'INTERIOR', label: 'Vacuum boot', sort: 6 });

    const clear = callsMatching(UPDATE_ACTION)[0];
    expect(clear.tx).toBe(true);
    expect(clear.sql).toMatch(/verified_by_user_id = NULL, verified_at = NULL/);
    expect(clear.sql).toMatch(/WHERE check_id = @check_id/);
    expect(clear.inputs).toMatchObject({ check_id: CHECK_ID });

    const check = callsMatching(UPDATE_CHECK)[0];
    expect(check.tx).toBe(true);
    expect(check.sql).toMatch(/status = 'QC_FAILED'/);
    expect(check.inputs).toMatchObject({ id: CHECK_ID, note: 'Spare tyre still flat after prep' });

    expect(kinds()).toEqual(['QC_FAIL']);
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({
      from_value: 'READY_FOR_QC', to_value: 'QC_FAILED', note: 'Spare tyre still flat after prep', actor_user_id: QC_LEAD.userId,
    });
    expect(m.render).not.toHaveBeenCalled();
    expect(db.commits).toBe(1);
    expect(view).toEqual({ id: CHECK_ID, fresh: true });
  });

  it('locks the check first, then actions, check update, event', async () => {
    given({}, [{ id: 'a-1', ...VERIFIED }]);
    await failQc(pool as never, CHECK_ID, FAIL, QC_LEAD);
    const lock = firstIndex(LOCKED_HEADER);
    expect(db.calls[lock].tx).toBe(true);
    expect(lock).toBeLessThan(firstIndex(INSERT_ACTION));
    expect(firstIndex(INSERT_ACTION)).toBeLessThan(firstIndex(UPDATE_CHECK));
    expect(firstIndex(UPDATE_CHECK)).toBeLessThan(firstIndex(EVENT));
  });

  it('starts the QC actions at sort 0 on a check with none', async () => {
    given({}, []);
    await failQc(pool as never, CHECK_ID, { ...FAIL, actions: [{ category: 'OTHER', label: 'Wash' }] }, QC_LEAD);
    expect(callsMatching(INSERT_ACTION)[0].inputs.sort).toBe(0);
  });

  it('the next action write moves a QC_FAILED check back to IN_PREP (lifecycle rule)', () => {
    expect(statusAfterActions('QC_FAILED', [{ status: 'OPEN' }])).toBe('IN_PREP');
  });

  it('refuses a check that is not ready for QC with BAD_STATUS, nothing written', async () => {
    given({ status: 'IN_PREP' }, []);
    await rejects(failQc(pool as never, CHECK_ID, FAIL, QC_LEAD), 'BAD_STATUS');
    expect(db.begins).toBe(0);
    expect(wrote()).toBe(false);
  });

  it('a stale version is a CONFLICT with no write', async () => {
    given({}, []);
    await rejects(failQc(pool as never, CHECK_ID, { ...FAIL, rowVersion: STALE }, QC_LEAD), 'CONFLICT');
    expect(db.begins).toBe(0);
    expect(wrote()).toBe(false);
  });

  it('a version that moved before the lock is a CONFLICT, rolled back', async () => {
    given({}, []);
    onSql(LOCKED_HEADER, [headerRow({ row_version: '0x00000000000007D2' })]);
    await rejects(failQc(pool as never, CHECK_ID, FAIL, QC_LEAD), 'CONFLICT');
    expect(db.rollbacks).toBe(1);
    expect(wrote()).toBe(false);
  });

  it('answers NOT_FOUND for an unknown check', async () => {
    onSql(HEADER, []);
    await rejects(failQc(pool as never, CHECK_ID, FAIL, QC_LEAD), 'NOT_FOUND');
    expect(wrote()).toBe(false);
  });

  it('validates the note (10–1000) and the actions (1–20) before any read', async () => {
    await rejects(failQc(pool as never, CHECK_ID, { ...FAIL, note: ' too short ' }, QC_LEAD), 'INVALID');
    await rejects(failQc(pool as never, CHECK_ID, { ...FAIL, note: 'x'.repeat(1001) }, QC_LEAD), 'INVALID');
    await rejects(failQc(pool as never, CHECK_ID, { ...FAIL, actions: [] }, QC_LEAD), 'INVALID');
    const many = Array.from({ length: 21 }, (_, i) => ({ category: 'OTHER' as const, label: `Item ${i}` }));
    await rejects(failQc(pool as never, CHECK_ID, { ...FAIL, actions: many }, QC_LEAD), 'INVALID');
    await rejects(failQc(pool as never, CHECK_ID, { ...FAIL, actions: [{ category: 'NOPE' as never, label: 'x' }] }, QC_LEAD), 'INVALID');
    expect(db.calls).toHaveLength(0);
  });

  it('answers NOT_READY when the schema is absent, before any read', async () => {
    m.hasSchema.mockResolvedValue(false);
    await rejects(failQc(pool as never, CHECK_ID, FAIL, QC_LEAD), 'NOT_READY');
    expect(db.calls).toHaveLength(0);
  });
});
