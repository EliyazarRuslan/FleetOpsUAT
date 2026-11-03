// SAS statement lifecycle (spec 2026-10-23 §3.3, §4 step 7, §3.6):
//   sign   — strict validation of the opened form, signature images verified
//            against the SHA-256 recorded by the pad (same integrity rule as
//            vouchers) and never already used by another statement, envelope
//            bound to this report + its form digest, statement locked, case's
//            report_filed_at stamped.
//   void   — with a reason, from DRAFT or SIGNED.
//   reveal — audited clear NRIC for staff (never a mobile session); the
//            NRIC_REVEAL event names the person, never the number.
//   recordNricAccess — the same audit for every other clear-NRIC read (the
//            full PDF, its email, an IC / DL file); fails closed.
// Callers enforce accidents:report-create / report-void / reveal-nric.
import { createHash } from 'crypto';
import { sql } from '@/lib/db';
import { sasSignSchema, signReportSchema, type SignReportInput } from '@/lib/accidents/sasForm';
import { revealRequestSchema, voidReportSchema, type RevealRequest } from '@/lib/accidents/schemas';
import { readUploadByAppUrl } from '@/server/sharepoint/store';
import { AccidentError } from './errors';
import { recordEvent } from './events';
import { openForm, revealTarget } from './reportCodec';
import { DB_NOW_SQL, sgIsoFromWall, sgWallSql, sgWallTime } from './sqlTime';
import { decodeRow, formDigest, lockReport, type ReportRow, type SignatureEntry, type SignatureEnvelope } from './reports';
import { inAccidentTransaction, requireAccidentSchema, type Actor, type Exec } from './txn';

const sha256Hex = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

function valid<T>(r: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } }): T {
  if (!r.success) throw new AccidentError('INVALID', r.error.issues[0]?.message ?? 'Invalid request');
  return r.data;
}

export interface SignDeps {
  readUpload: (url: string) => Promise<{ buffer: Buffer } | null>;
}

/** The stored PNG must still be the bytes the pad hashed. */
async function verifySignatureImage(s: { url: string; sha256: string }, deps: SignDeps): Promise<void> {
  const file = await deps.readUpload(s.url);
  if (!file) throw new AccidentError('INVALID', 'A signature image is missing — sign again');
  if (sha256Hex(file.buffer) !== s.sha256.toLowerCase()) {
    throw new AccidentError('INVALID', 'A signature image changed after it was drawn — sign again');
  }
}

async function verifySignatureImages(input: SignReportInput, deps: SignDeps): Promise<void> {
  const signed = input.policyholder ? [input.driver, input.policyholder] : [input.driver];
  await Promise.all(signed.map((s) => verifySignatureImage(s, deps)));
}

function signedForm(row: ReportRow) {
  const { form, driver } = decodeRow(row);
  const result = sasSignSchema.safeParse(openForm(form, driver, row.id));
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new AccidentError('INVALID', 'The statement is incomplete', issues);
  }
  return result.data;
}

function envelope(row: ReportRow, input: SignReportInput, actor: Actor, signedAt: string): SignatureEnvelope {
  const entries: SignatureEntry[] = [{ role: 'DRIVER', url: input.driver.url, sha256: input.driver.sha256.toLowerCase(), signedAt }];
  if (input.policyholder) {
    entries.push({ role: 'POLICYHOLDER', url: input.policyholder.url, sha256: input.policyholder.sha256.toLowerCase(), signedAt });
  }
  entries.push({ role: 'WITNESS', name: input.witness.name, userId: actor.userId ?? null, mobileUserId: actor.mobileUserId ?? null, signedAt });
  return { reportId: row.id, formSha256: formDigest(row), entries };
}

/** A signature image belongs to one statement: refuse one another report already carries. */
async function assertSignaturesUnused(exec: Exec, reportId: string, input: SignReportInput): Promise<void> {
  const urls = input.policyholder ? [input.driver.url, input.policyholder.url] : [input.driver.url];
  if (new Set(urls).size !== urls.length) throw new AccidentError('INVALID', 'The driver and the policyholder must each sign');
  for (const url of urls) {
    const r = await exec()
      .input('id', sql.NVarChar(100), reportId)
      .input('url', sql.NVarChar(500), url)
      .query<{ id: string }>('SELECT TOP 1 id FROM fc_accident_reports WHERE id <> @id AND signatures IS NOT NULL AND CHARINDEX(@url, signatures) > 0');
    if (r.recordset.length > 0) throw new AccidentError('CONFLICT', 'That signature belongs to another statement — sign again');
  }
}

/** GETDATE() as SGT wall-time text; the app clock (pinned to SGT) only if the DB gives none back. */
async function dbNow(exec: Exec): Promise<string> {
  const r = await exec().query<{ now: string | null }>(DB_NOW_SQL);
  return r.recordset[0]?.now ?? sgWallTime(new Date());
}

async function stampCase(exec: Exec, caseId: string, form: ReturnType<typeof signedForm>): Promise<void> {
  await exec()
    .input('case_id', sql.NVarChar(100), caseId)
    .input('accident_at', sql.VarChar(30), sgWallTime(new Date(form.accident.occurredAt)))
    .input('driver_name', sql.NVarChar(200), form.driver.name)
    .query(`
      UPDATE fc_accident_cases SET report_filed_at = COALESCE(report_filed_at, GETDATE()),
        accident_at = COALESCE(accident_at, ${sgWallSql('accident_at')}), driver_name = COALESCE(driver_name, @driver_name),
        updated_at = GETDATE()
      WHERE id = @case_id`);
}

export async function signReport(
  reportId: string, raw: SignReportInput, actor: Actor, deps: SignDeps = { readUpload: readUploadByAppUrl },
): Promise<{ signedAt: string }> {
  const input = valid(signReportSchema.safeParse(raw));
  await verifySignatureImages(input, deps);
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    const row = await lockReport(exec, reportId);
    if (row.status !== 'DRAFT') throw new AccidentError('NOT_DRAFT', 'Only a draft statement can be signed');
    const form = signedForm(row);
    await assertSignaturesUnused(exec, reportId, input);
    // One time base: the DB clock (SGT wall) for signed_at AND the envelope.
    const now = await dbNow(exec);
    const signedAt = sgIsoFromWall(now);
    await exec()
      .input('id', sql.NVarChar(100), reportId)
      .input('signed_at', sql.VarChar(30), now)
      .input('signatures', sql.NVarChar(sql.MAX), JSON.stringify(envelope(row, input, actor, signedAt)))
      .query(`UPDATE fc_accident_reports SET status = 'SIGNED', signed_at = ${sgWallSql('signed_at')}, signatures = @signatures,
        revision = revision + 1, updated_at = GETDATE() WHERE id = @id`);
    await stampCase(exec, row.case_id, form);
    await recordEvent(exec, row.case_id, { kind: 'REPORT', from: 'DRAFT', to: 'SIGNED', note: `Witnessed by ${input.witness.name}` }, actor);
    return { signedAt };
  }, 'signReport');
}

export async function voidReport(reportId: string, raw: { reason: string }, actor: Actor): Promise<void> {
  const { reason } = valid(voidReportSchema.safeParse(raw));
  await requireAccidentSchema();
  await inAccidentTransaction(async (exec) => {
    const row = await lockReport(exec, reportId);
    if (row.status === 'VOID') throw new AccidentError('CONFLICT', 'The statement is already void');
    await exec()
      .input('id', sql.NVarChar(100), reportId)
      .input('reason', sql.NVarChar(500), reason)
      .query(`UPDATE fc_accident_reports SET status = 'VOID', voided_at = GETDATE(), void_reason = @reason,
        revision = revision + 1, updated_at = GETDATE() WHERE id = @id`);
    await recordEvent(exec, row.case_id, { kind: 'REPORT', from: row.status, to: 'VOID', note: reason }, actor);
  }, 'voidReport');
}

/** Clear NRIC for an authorised staff user; the audit row commits with the read. */
export async function revealNric(reportId: string, raw: RevealRequest, actor: Actor): Promise<string> {
  const { target, reason } = valid(revealRequestSchema.safeParse(raw));
  if (actor.userId == null) throw new AccidentError('INVALID', 'NRIC reveal is available to office staff only');
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    const row = await lockReport(exec, reportId);
    const { form, driver } = decodeRow(row);
    const clear = revealTarget(form, driver, reportId, target);
    if (!clear) throw new AccidentError('NOT_FOUND', 'No NRIC is stored for that person');
    const who = target.who === 'driver' ? 'driver' : `${target.who}:${target.id}`;
    await recordEvent(exec, row.case_id, { kind: 'NRIC_REVEAL', from: null, to: who, note: reason }, actor);
    return clear;
  }, 'revealNric');
}

/**
 * Audit a clear-NRIC read other than the reveal (`PDF_FULL`, `PDF_EMAIL_FULL`,
 * `FILE:<kind>`) as an NRIC_REVEAL event. Fails closed: callers write this
 * BEFORE handing out the bytes and must not hand them out if it throws.
 */
export async function recordNricAccess(caseId: string, what: string, note: string, actor: Actor): Promise<void> {
  if (actor.userId == null) throw new AccidentError('INVALID', 'Full NRIC copies are available to office staff only');
  await requireAccidentSchema();
  await inAccidentTransaction(
    (exec) => recordEvent(exec, caseId, { kind: 'NRIC_REVEAL', from: null, to: what, note }, actor),
    'recordNricAccess',
  );
}
