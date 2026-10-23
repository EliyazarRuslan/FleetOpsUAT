import { randomBytes } from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { callsMatching, db, onSql, resetDb, sqlError } from './__fixtures__/fakeDb';
import { AccidentError } from './errors';
import type { ReportCreateInput } from '@/lib/accidents/schemas';
import { createDraft, findReportIdByClientId, getReport, updateDraft } from './reports';

const form = () => fullForm() as ReportCreateInput['form'];

const mobile = { mobileUserId: 'mu-1' };
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));
const INSERT_REPORT = /INSERT INTO fc_accident_reports/;
const OPEN_CASE = /WHERE vehicle_number = @vn AND incident_no IS NOT NULL/;

beforeEach(() => {
  resetDb();
  vi.stubEnv('ACCIDENT_PII_KEY', randomBytes(32).toString('base64'));
  vi.stubEnv('ACCIDENT_PII_KEY_ID', 'k1');
  onSql(/MERGE fc_accident_incident_counters/, [{ yr: 2026, last_no: 3 }]);
});

describe('createDraft', () => {
  it('attaches to the plate’s open incident case under a range lock', async () => {
    onSql(OPEN_CASE, [{ id: 'a1', incident_no: 'ACC-2026-00001' }]);
    const out = await createDraft({ vehicleNo: 'SBA1234A' }, mobile);
    expect(out).toMatchObject({ caseId: 'a1', incidentNo: 'ACC-2026-00001', created: true });
    expect(callsMatching(OPEN_CASE)[0].sql).toContain('WITH (UPDLOCK, HOLDLOCK)');
    expect(callsMatching(/MERGE fc_accident_incident_counters/)).toHaveLength(0);
  });

  it('opens a new incident case when the plate has none', async () => {
    onSql(OPEN_CASE, []);
    const out = await createDraft({ form: { accident: { vehicleNo: 'sba1234a', occurredAt: '2026-10-22T08:15:00+08:00' } } }, mobile);
    expect(out).toMatchObject({ incidentNo: 'ACC-2026-00003', created: true });
    expect(callsMatching(/INSERT INTO fc_accident_cases/)[0].inputs).toMatchObject({ veh: 'SBA1234A', doa: '22/10/2026 0815HRS' });
    expect(db.commits).toBe(1);
  });

  it('stores the form sealed: no clear NRIC anywhere in the INSERT', async () => {
    onSql(OPEN_CASE, [{ id: 'a1', incident_no: 'ACC-2026-00001' }]);
    await createDraft({ vehicleNo: 'SBA1234A', form: form(), clientReportId: 'cr-1' }, mobile);
    const ins = callsMatching(INSERT_REPORT)[0].inputs;
    expect(JSON.stringify(ins)).not.toContain('S1234567D');
    expect(JSON.stringify(ins)).not.toContain('T1234567J');
    expect(Buffer.isBuffer(ins.nric)).toBe(true);
    expect(ins).toMatchObject({ key_id: 'k1', client_id: 'cr-1', mobile: 'mu-1', sketch: null });
    expect(JSON.parse(String(ins.form)).sketch.url).toBeUndefined(); // only attachSketch sets the file
    expect(callsMatching(/INSERT INTO fc_accident_events/).map((c) => c.inputs.kind)).toEqual(['REPORT']);
  });

  it('a mobile retry with the same client id returns the same draft', async () => {
    onSql(/WHERE created_by_mobile_user_id = @m AND client_report_id = @c/, [{ id: 'r1', case_id: 'a1' }]);
    expect(await createDraft({ vehicleNo: 'SBA1234A', clientReportId: 'cr-1' }, mobile)).toEqual({ id: 'r1', caseId: 'a1', created: false });
    expect(db.begins).toBe(0);
  });

  it('a racing duplicate (unique index) also resolves to the existing draft', async () => {
    let lookups = 0;
    onSql(/WHERE created_by_mobile_user_id = @m AND client_report_id = @c/, () => (lookups++ === 0 ? [] : [{ id: 'r1', case_id: 'a1' }]));
    onSql(OPEN_CASE, [{ id: 'a1', incident_no: 'ACC-2026-00001' }]);
    onSql(INSERT_REPORT, sqlError(2601));
    expect(await createDraft({ vehicleNo: 'SBA1234A', clientReportId: 'cr-1' }, mobile)).toEqual({ id: 'r1', caseId: 'a1', created: false });
    expect(db.rollbacks).toBe(1);
  });

  it('refuses a legacy case, an unknown case and an empty request', async () => {
    onSql(/FROM fc_accident_cases WITH \(UPDLOCK, HOLDLOCK\) WHERE id = @id/, [{ status: null, section: 'In Workshop', incident_no: null }]);
    expect(await code(createDraft({ caseId: 'old' }, mobile))).toBe('LEGACY_CASE');
    onSql(/FROM fc_accident_cases WITH \(UPDLOCK, HOLDLOCK\) WHERE id = @id/, []);
    expect(await code(createDraft({ caseId: 'zz' }, mobile))).toBe('NOT_FOUND');
    expect(await code(createDraft({}, mobile))).toBe('INVALID');
  });

  it('fails closed when the flag is on but the PII key is missing', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    vi.stubEnv('ACCIDENT_PII_KEY', '');
    expect(await code(createDraft({ vehicleNo: 'SBA1234A' }, mobile))).toMatch(/PiiKeyError|ACCIDENT_PII_KEY/);
    expect(db.begins).toBe(0);
  });
});

describe('updateDraft / getReport', () => {
  async function storedRow(status = 'DRAFT', revision = 2) {
    onSql(OPEN_CASE, [{ id: 'a1', incident_no: 'ACC-2026-00001' }]);
    await createDraft({ vehicleNo: 'SBA1234A', form: form() }, mobile);
    const ins = callsMatching(INSERT_REPORT)[0].inputs;
    return {
      id: ins.id, case_id: 'a1', status, form_data: ins.form, driver_nric_enc: ins.nric, nric_key_id: ins.key_id,
      signatures: null, pdf_url: null, signed_at: null, voided_at: null, void_reason: null, revision,
      created_by_user_id: null, created_by_mobile_user_id: 'mu-1', created_at: new Date(0), updated_at: new Date(0),
    };
  }
  const LOCK = /FROM fc_accident_reports WITH \(UPDLOCK, HOLDLOCK\)/;

  it('merges a section, keeps the stored NRIC and bumps the revision', async () => {
    const row = await storedRow();
    onSql(LOCK, [row]);
    const out = await updateDraft(String(row.id), { form: { driver: { name: 'New Name' } }, expectedRevision: 2 });
    expect(out).toEqual({ revision: 3 });
    const upd = callsMatching(/UPDATE fc_accident_reports SET/)[0];
    expect(upd.sql).toContain('revision = revision + 1');
    expect(JSON.parse(String(upd.inputs.form)).driver).toEqual({ name: 'New Name', nricMasked: 'S****567D' });
    expect(Buffer.isBuffer(upd.inputs.nric)).toBe(true);
  });

  it('ignores a draft older than the newest applied one (client edit stamp) — no write (M4)', async () => {
    const row = await storedRow();
    const form = JSON.parse(String(row.form_data));
    onSql(LOCK, [{ ...row, form_data: JSON.stringify({ ...form, clientSeq: 2000 }) }]);
    expect(await updateDraft(String(row.id), { form: { driver: { name: 'Old' } }, clientSeq: 1000 })).toEqual({ revision: 2, ignored: true });
    expect(callsMatching(/UPDATE fc_accident_reports SET/)).toHaveLength(0);
    expect(await updateDraft(String(row.id), { form: { driver: { name: 'New' } }, clientSeq: 3000 })).toEqual({ revision: 3 });
    expect(JSON.parse(String(callsMatching(/UPDATE fc_accident_reports SET/)[0].inputs.form)).clientSeq).toBe(3000);
  });

  it('refuses a stale revision and a signed / void statement', async () => {
    const row = await storedRow('DRAFT', 5);
    onSql(LOCK, [row]);
    expect(await code(updateDraft(String(row.id), { form: {}, expectedRevision: 4 }))).toBe('CONFLICT');
    onSql(LOCK, [{ ...row, status: 'SIGNED' }]);
    expect(await code(updateDraft(String(row.id), { form: {} }))).toBe('NOT_DRAFT');
  });

  it('getReport returns masks only — never a token or clear NRIC', async () => {
    const row = await storedRow();
    onSql(/FROM fc_accident_reports\s+WHERE id = @id/, [row]);
    const view = await getReport(String(row.id));
    const json = JSON.stringify(view);
    expect(json).not.toContain('S1234567D');
    expect(json).not.toContain('k1.');
    expect(view.form.driver?.nricMasked).toBe('S****567D');
    expect(view.form.parties?.thirdParties?.[0].nricMasked).toBe('T****567J');
    expect(view).not.toHaveProperty('driverNricEnc');
  });
});

describe('createDraft — origin (M2)', () => {
  it('stores the server-resolved origin inside form_data', async () => {
    onSql(OPEN_CASE, [{ id: 'a1', incident_no: 'ACC-2026-00001' }]);
    await createDraft({ vehicleNo: 'SBA1234A', clientReportId: 'cr-1' }, mobile, { origin: { kind: 'JOB', id: 'job-9' } });
    const ins = callsMatching(INSERT_REPORT)[0].inputs;
    expect(JSON.parse(String(ins.form)).origin).toEqual({ kind: 'JOB', id: 'job-9' });
  });
});

describe('findReportIdByClientId', () => {
  it('looks up the caller’s own draft by client id only', async () => {
    onSql(/WHERE created_by_mobile_user_id = @m AND client_report_id = @c/, [{ id: 'r1', case_id: 'a1' }]);
    expect(await findReportIdByClientId('mu-1', 'cr-1')).toBe('r1');
    expect(callsMatching(/client_report_id = @c/)[0].inputs).toMatchObject({ m: 'mu-1', c: 'cr-1' });
  });
  it('null when none', async () => {
    expect(await findReportIdByClientId('mu-1', 'cr-x')).toBeNull();
  });
});
