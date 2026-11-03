import { createHash, randomBytes } from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
vi.mock('@/server/sharepoint/store', () => ({ readUploadByAppUrl: vi.fn() }));
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { sasDraftSchema } from '@/lib/accidents/sasForm';
import { callsMatching, db, onSql, resetDb } from './__fixtures__/fakeDb';
import { AccidentError } from './errors';
import { EMPTY_STORED, mergeAndSeal } from './reportCodec';
import { revealNric, signReport, voidReport } from './reportLifecycle';

const staff = { userId: 4 };
const LOCK = /FROM fc_accident_reports WITH \(UPDLOCK, HOLDLOCK\)/;
const EVENT = /INSERT INTO fc_accident_events/;
const PNG = Buffer.from('signature-png');
const PNG_SHA = createHash('sha256').update(PNG).digest('hex');
const sig = { url: '/uploads/accidents/sig.png', sha256: PNG_SHA };
const readUpload = vi.fn(async (url: string) => (url ? { buffer: PNG, contentType: 'image/png' } : null));

const caught = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as AccidentError);
const code = async (p: Promise<unknown>) => (await caught(p))?.code ?? 'ok';

function row(form = sasDraftSchema.parse(fullForm()), status = 'DRAFT') {
  const sealed = mergeAndSeal(EMPTY_STORED, null, form, 'r1');
  // The sketch file is set by its upload route (attachSketch), never by a patch.
  const stored = form.sketch?.url ? { ...sealed.form, sketch: { ...sealed.form.sketch, url: form.sketch.url } } : sealed.form;
  return {
    id: 'r1', case_id: 'a1', status, form_data: JSON.stringify(stored),
    driver_nric_enc: sealed.driver?.blob ?? null, nric_key_id: sealed.driver?.keyId ?? null,
    signatures: null, pdf_url: null, signed_at: null, voided_at: null, void_reason: null, revision: 3,
    created_by_user_id: null, created_by_mobile_user_id: 'mu-1', created_at: new Date(0), updated_at: new Date(0),
  };
}

beforeEach(() => {
  resetDb();
  readUpload.mockClear();
  vi.stubEnv('ACCIDENT_PII_KEY', randomBytes(32).toString('base64'));
  vi.stubEnv('ACCIDENT_PII_KEY_ID', 'k1');
});

describe('signReport', () => {
  it('signedAt comes from the DB clock (SGT wall time, explicit +08:00) and accident_at is pinned to SGT (M5)', async () => {
    onSql(LOCK, [row()]);
    onSql(/CONVERT\(varchar\(23\), GETDATE\(\), 126\)/, [{ now: '2026-10-23T09:00:01.250' }]);
    const out = await signReport('r1', { driver: sig, witness: { name: 'CCR Ahmad' } }, { mobileUserId: 'mu-1' }, { readUpload });
    expect(out.signedAt).toBe('2026-10-23T09:00:01.250+08:00');
    const upd = callsMatching(/UPDATE fc_accident_reports SET status = 'SIGNED'/)[0];
    expect(upd.sql).toContain('signed_at = CONVERT(DATETIME2, @signed_at, 126)');
    expect(upd.inputs.signed_at).toBe('2026-10-23T09:00:01.250');
    expect(JSON.parse(String(upd.inputs.signatures)).entries[0].signedAt).toBe('2026-10-23T09:00:01.250+08:00');
    const kase = callsMatching(/UPDATE fc_accident_cases SET report_filed_at = COALESCE/)[0];
    expect(kase.sql).toContain('CONVERT(DATETIME2, @accident_at, 126)');
    expect(kase.inputs.accident_at).toBe('2026-10-22T08:15:00.000');
  });

  it('validates strictly, verifies signature bytes, locks the statement and stamps the case', async () => {
    onSql(LOCK, [row()]);
    await signReport('r1', { driver: sig, witness: { name: 'CCR Ahmad' } }, { mobileUserId: 'mu-1' }, { readUpload });
    expect(readUpload).toHaveBeenCalledWith('/uploads/accidents/sig.png');
    const upd = callsMatching(/UPDATE fc_accident_reports SET status = 'SIGNED'/)[0];
    const env = JSON.parse(String(upd.inputs.signatures));
    expect(env.formSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(env.reportId).toBe('r1');
    expect(env.entries.map((e: { role: string }) => e.role)).toEqual(['DRIVER', 'WITNESS']);
    expect(env.entries[1]).toMatchObject({ name: 'CCR Ahmad', mobileUserId: 'mu-1' });
    const kase = callsMatching(/UPDATE fc_accident_cases SET report_filed_at = COALESCE/)[0];
    expect(kase.inputs).toMatchObject({ case_id: 'a1', driver_name: 'Tan Ah Kow' });
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ kind: 'REPORT', from_value: 'DRAFT', to_value: 'SIGNED' });
    expect(db.commits).toBe(1);
  });

  it('an incomplete statement cannot be signed — issues name the fields', async () => {
    const draft = sasDraftSchema.parse(fullForm());
    delete draft.sketch;
    onSql(LOCK, [row(draft)]);
    const err = await caught(signReport('r1', { driver: sig, witness: { name: 'A' } }, staff, { readUpload }));
    expect(err?.code).toBe('INVALID');
    expect(err?.issues?.map((i) => i.path)).toContain('sketch');
    expect(callsMatching(/UPDATE fc_accident_reports/)).toHaveLength(0);
  });

  it('refuses a signature image that changed after it was drawn, or is missing', async () => {
    onSql(LOCK, [row()]);
    expect(await code(signReport('r1', { driver: { ...sig, sha256: 'b'.repeat(64) }, witness: { name: 'A' } }, staff, { readUpload }))).toBe('INVALID');
    readUpload.mockResolvedValueOnce(null as never);
    expect(await code(signReport('r1', { driver: sig, witness: { name: 'A' } }, staff, { readUpload }))).toBe('INVALID');
    expect(db.begins).toBe(0);
  });

  it('refuses a signature image another statement already used (no reuse across reports)', async () => {
    onSql(LOCK, [row()]);
    onSql(/CHARINDEX\(@url, signatures\)/, (i) => (i.url === sig.url ? [{ id: 'r2' }] : []));
    expect(await code(signReport('r1', { driver: sig, witness: { name: 'A' } }, staff, { readUpload }))).toBe('CONFLICT');
    expect(callsMatching(/UPDATE fc_accident_reports SET status = 'SIGNED'/)).toHaveLength(0);
    const q = callsMatching(/CHARINDEX\(@url, signatures\)/)[0];
    expect(q.sql).toContain('id <> @id');
  });

  it('only a draft can be signed', async () => {
    onSql(LOCK, [row(undefined, 'SIGNED')]);
    expect(await code(signReport('r1', { driver: sig, witness: { name: 'A' } }, staff, { readUpload }))).toBe('NOT_DRAFT');
  });
});

describe('voidReport', () => {
  it('voids with a reason and logs it', async () => {
    onSql(LOCK, [row(undefined, 'SIGNED')]);
    await voidReport('r1', { reason: 'Duplicate statement' }, staff);
    expect(callsMatching(/UPDATE fc_accident_reports SET status = 'VOID'/)[0].inputs).toMatchObject({ reason: 'Duplicate statement' });
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ kind: 'REPORT', from_value: 'SIGNED', to_value: 'VOID', note: 'Duplicate statement' });
  });

  it('refuses a missing reason or an already void statement', async () => {
    expect(await code(voidReport('r1', { reason: '' }, staff))).toBe('INVALID');
    onSql(LOCK, [row(undefined, 'VOID')]);
    expect(await code(voidReport('r1', { reason: 'x' }, staff))).toBe('CONFLICT');
  });
});

describe('revealNric', () => {
  it('returns the clear NRIC and writes an NRIC_REVEAL audit event without the number', async () => {
    onSql(LOCK, [row()]);
    const clear = await revealNric('r1', { target: { who: 'thirdParty', id: 't1' }, reason: 'Insurer query' }, staff);
    expect(clear).toBe('T1234567J');
    const ev = callsMatching(EVENT)[0].inputs;
    expect(ev).toMatchObject({ case_id: 'a1', kind: 'NRIC_REVEAL', to_value: 'thirdParty:t1', note: 'Insurer query', actor_user_id: 4 });
    expect(JSON.stringify(ev)).not.toContain('T1234567J');
    expect(db.commits).toBe(1);
  });

  it('is staff-only (never from a mobile session)', async () => {
    expect(await code(revealNric('r1', { target: { who: 'driver' }, reason: 'x' }, { mobileUserId: 'mu-1' }))).toBe('INVALID');
    expect(db.begins).toBe(0);
  });

  it('NOT_FOUND when that person has no NRIC stored; no audit row', async () => {
    onSql(LOCK, [row()]);
    expect(await code(revealNric('r1', { target: { who: 'passenger', id: 'p1' }, reason: 'x' }, staff))).toBe('NOT_FOUND');
    expect(callsMatching(EVENT)).toHaveLength(0);
  });
});
