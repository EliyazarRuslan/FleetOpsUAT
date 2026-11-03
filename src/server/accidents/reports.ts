// SAS statements (spec 2026-10-23 §3.3): draft create / autosave and masked
// reads. Signing, voiding and the NRIC reveal live in ./reportLifecycle.ts.
// Clear NRICs are sealed (./reportCodec.ts) before any INSERT/UPDATE and no
// read here ever returns one. Callers enforce accidents:report-create and
// mobile job ownership; the store enforces state, revision and idempotency.
import { createHash } from 'node:crypto';
import { getReadPool, sql } from '@/lib/db';
import { reportCreateSchema, reportUpdateSchema, type ReportCreateInput, type ReportUpdateInput } from '@/lib/accidents/schemas';
import type { ReportStatus } from '@/lib/accidents/vocabulary';
import { assertPiiReady, type SealedPii } from '@/server/pii/nricCrypto';
import { insertCase, lockCase } from './cases';
import { AccidentError } from './errors';
import { recordEvent } from './events';
import { EMPTY_STORED, maskedForm, mergeAndSeal, type MaskedForm, type ReportOrigin, type StoredForm } from './reportCodec';
import { inAccidentTransaction, isUniqueViolation, newId, requireAccidentSchema, type Actor, type Exec } from './txn';

export interface ReportRow {
  id: string;
  case_id: string;
  status: ReportStatus;
  form_data: string;
  driver_nric_enc: Buffer | null;
  nric_key_id: string | null;
  signatures: string | null;
  pdf_url: string | null;
  signed_at: Date | null;
  voided_at: Date | null;
  void_reason: string | null;
  revision: number;
  created_by_user_id: number | null;
  created_by_mobile_user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

const REPORT_COLUMNS = `id, case_id, status, form_data, driver_nric_enc, nric_key_id, signatures, pdf_url, signed_at,
  voided_at, void_reason, revision, created_by_user_id, created_by_mobile_user_id, created_at, updated_at`;

export function decodeRow(row: ReportRow): { form: StoredForm; driver: SealedPii | null } {
  const form = JSON.parse(row.form_data || '{}') as StoredForm;
  const driver = row.driver_nric_enc && row.nric_key_id ? { keyId: row.nric_key_id, blob: Buffer.from(row.driver_nric_enc) } : null;
  return { form, driver };
}

export async function lockReport(exec: Exec, reportId: string): Promise<ReportRow> {
  const r = await exec().input('id', sql.NVarChar(100), reportId)
    .query<ReportRow>(`SELECT ${REPORT_COLUMNS} FROM fc_accident_reports WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`);
  const row = r.recordset[0];
  if (!row) throw new AccidentError('NOT_FOUND', 'Accident statement not found');
  return row;
}

function valid<T>(r: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } }): T {
  if (!r.success) throw new AccidentError('INVALID', r.error.issues[0]?.message ?? 'Invalid statement');
  return r.data;
}

/** The plate's open incident case (range-locked so two CCRs cannot open two), else a new one. */
async function caseForPlate(exec: Exec, vehicleNo: string, accidentAt: string | undefined, actor: Actor) {
  const open = await exec().input('vn', sql.NVarChar(50), vehicleNo).query<{ id: string; incident_no: string }>(`
    SELECT TOP 1 id, incident_no FROM fc_accident_cases WITH (UPDLOCK, HOLDLOCK)
    WHERE vehicle_number = @vn AND incident_no IS NOT NULL AND status <> 'CLOSED'
    ORDER BY created_at DESC`);
  const hit = open.recordset[0];
  if (hit) return { id: hit.id, incidentNo: hit.incident_no };
  return insertCase(exec, { vehicleNo, accidentAt }, actor);
}

async function resolveCase(exec: Exec, input: ReturnType<typeof reportCreateSchema.parse>, actor: Actor) {
  if (input.caseId) {
    const row = await lockCase(exec, input.caseId);
    if (!row.incident_no) throw new AccidentError('LEGACY_CASE', 'This case predates incident tracking — open a new incident');
    return { id: input.caseId, incidentNo: row.incident_no };
  }
  const plate = (input.vehicleNo ?? input.form?.accident?.vehicleNo) as string;
  return caseForPlate(exec, plate, input.form?.accident?.occurredAt, actor);
}

async function byClientId(mobileUserId: string, clientReportId: string) {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('m', sql.NVarChar(100), mobileUserId)
    .input('c', sql.NVarChar(100), clientReportId)
    .query<{ id: string; case_id: string }>(
      'SELECT id, case_id FROM fc_accident_reports WHERE created_by_mobile_user_id = @m AND client_report_id = @c',
    );
  return r.recordset[0] ?? null;
}

async function existingDraft(actor: Actor, clientReportId: string | undefined) {
  if (!clientReportId || !actor.mobileUserId) return null;
  const row = await byClientId(actor.mobileUserId, clientReportId);
  return row ? { id: row.id, caseId: row.case_id, created: false as const } : null;
}

/** The caller's statement started offline under `clientReportId`, once it has synced. */
export async function findReportIdByClientId(mobileUserId: string, clientReportId: string): Promise<string | null> {
  await requireAccidentSchema();
  return (await byClientId(mobileUserId, clientReportId))?.id ?? null;
}

export interface CreateDraftOptions {
  /** Server-resolved source (job / recovery / standalone); never taken from the client form. */
  origin?: ReportOrigin;
}

export type CreateDraftResult = { id: string; caseId: string; created: false } | { id: string; caseId: string; incidentNo: string; created: true };

export async function createDraft(raw: ReportCreateInput, actor: Actor, opts: CreateDraftOptions = {}): Promise<CreateDraftResult> {
  const input = valid(reportCreateSchema.safeParse(raw));
  assertPiiReady();
  await requireAccidentSchema();
  const existing = await existingDraft(actor, input.clientReportId);
  if (existing) return existing;
  try {
    return await inAccidentTransaction(async (exec) => {
      const kase = await resolveCase(exec, input, actor);
      const id = newId();
      const start: StoredForm = opts.origin ? { ...EMPTY_STORED, origin: opts.origin } : EMPTY_STORED;
      const { form, driver } = mergeAndSeal(start, null, input.form ?? {}, id);
      await exec()
        .input('id', sql.NVarChar(100), id)
        .input('case_id', sql.NVarChar(100), kase.id)
        .input('form', sql.NVarChar(sql.MAX), JSON.stringify(form))
        .input('nric', sql.VarBinary(256), driver?.blob ?? null)
        .input('key_id', sql.VarChar(20), driver?.keyId ?? null)
        .input('sketch', sql.NVarChar(500), form.sketch?.url || null)
        .input('lat', sql.Decimal(9, 6), input.gps?.lat ?? null)
        .input('lng', sql.Decimal(9, 6), input.gps?.lng ?? null)
        .input('client_id', sql.NVarChar(100), input.clientReportId || null)
        .input('mobile', sql.NVarChar(100), actor.mobileUserId ?? null)
        .input('user', sql.Int, actor.userId ?? null)
        .query(`
          INSERT INTO fc_accident_reports (id, case_id, status, form_data, driver_nric_enc, nric_key_id, sketch_url,
            gps_lat, gps_lng, client_report_id, created_by_mobile_user_id, created_by_user_id)
          VALUES (@id, @case_id, 'DRAFT', @form, @nric, @key_id, @sketch, @lat, @lng, @client_id, @mobile, @user)`);
      await recordEvent(exec, kase.id, { kind: 'REPORT', from: null, to: 'DRAFT', note: 'Statement started' }, actor);
      return { id, caseId: kase.id, incidentNo: kase.incidentNo, created: true as const };
    }, 'createDraft');
  } catch (error) {
    const raced = isUniqueViolation(error) ? await existingDraft(actor, input.clientReportId) : null;
    if (raced) return raced;
    throw error;
  }
}

/**
 * Autosave: whole sections replace stored ones; no event (it fires every 800 ms).
 * A phone draft carries `clientSeq`; one no newer than the newest applied (an
 * offline copy replayed after a live save) is ignored — `{ ignored: true }`.
 */
export async function updateDraft(reportId: string, raw: ReportUpdateInput): Promise<{ revision: number; ignored?: true }> {
  const input = valid(reportUpdateSchema.safeParse(raw));
  assertPiiReady();
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    const row = await lockReport(exec, reportId);
    if (row.status !== 'DRAFT') throw new AccidentError('NOT_DRAFT', 'The statement is signed or void and can no longer change');
    const prev = decodeRow(row);
    const appliedSeq = prev.form.clientSeq ?? -1;
    if (input.clientSeq !== undefined && input.clientSeq <= appliedSeq) return { revision: row.revision, ignored: true as const };
    if (input.expectedRevision !== undefined && input.expectedRevision !== row.revision) {
      throw new AccidentError('CONFLICT', 'The statement changed elsewhere — reload it');
    }
    const merged = mergeAndSeal(prev.form, prev.driver, input.form, reportId);
    const form = input.clientSeq === undefined ? merged.form : { ...merged.form, clientSeq: input.clientSeq };
    const { driver } = merged;
    await exec()
      .input('id', sql.NVarChar(100), reportId)
      .input('form', sql.NVarChar(sql.MAX), JSON.stringify(form))
      .input('nric', sql.VarBinary(256), driver?.blob ?? null)
      .input('key_id', sql.VarChar(20), driver?.keyId ?? null)
      .input('sketch', sql.NVarChar(500), form.sketch?.url || null)
      .input('lat', sql.Decimal(9, 6), input.gps?.lat ?? null)
      .input('lng', sql.Decimal(9, 6), input.gps?.lng ?? null)
      .query(`
        UPDATE fc_accident_reports SET form_data = @form, driver_nric_enc = @nric, nric_key_id = @key_id,
          sketch_url = @sketch, gps_lat = COALESCE(@lat, gps_lat), gps_lng = COALESCE(@lng, gps_lng),
          revision = revision + 1, updated_at = GETDATE()
        WHERE id = @id`);
    return { revision: row.revision + 1 };
  }, 'updateDraft');
}

export interface SignatureEntry {
  role: 'DRIVER' | 'POLICYHOLDER' | 'WITNESS';
  url?: string;
  sha256?: string;
  name?: string;
  userId?: number | null;
  mobileUserId?: string | null;
  signedAt: string;
}

export interface SignatureEnvelope {
  /** The statement this envelope was written for (a copied envelope fails verification). */
  reportId?: string;
  /** SHA-256 of the stored form + driver ciphertext at signing (tamper evidence). */
  formSha256: string;
  entries: SignatureEntry[];
}

/** SHA-256 of the stored form + driver ciphertext — what the envelope's formSha256 pins. */
export function formDigest(row: Pick<ReportRow, 'form_data' | 'driver_nric_enc'>): string {
  const cipher = row.driver_nric_enc ? Buffer.from(row.driver_nric_enc).toString('hex') : '';
  return createHash('sha256').update(`${row.form_data}\n${cipher}`).digest('hex');
}

export interface ReportView {
  id: string;
  caseId: string;
  status: ReportStatus;
  form: MaskedForm;
  signatures: SignatureEnvelope | null;
  pdfUrl: string | null;
  signedAt: Date | null;
  voidedAt: Date | null;
  voidReason: string | null;
  revision: number;
  createdByUserId: number | null;
  createdByMobileUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toView(row: ReportRow): ReportView {
  return {
    id: row.id,
    caseId: row.case_id,
    status: row.status,
    form: maskedForm(decodeRow(row).form),
    signatures: row.signatures ? (JSON.parse(row.signatures) as SignatureEnvelope) : null,
    pdfUrl: row.pdf_url,
    signedAt: row.signed_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    revision: row.revision,
    createdByUserId: row.created_by_user_id,
    createdByMobileUserId: row.created_by_mobile_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The stored row (sealed form + ciphertext) — server-side renderers only. */
export async function getReportRow(reportId: string): Promise<ReportRow> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('id', sql.NVarChar(100), reportId)
    .query<ReportRow>(`SELECT ${REPORT_COLUMNS} FROM fc_accident_reports WHERE id = @id`);
  const row = r.recordset[0];
  if (!row) throw new AccidentError('NOT_FOUND', 'Accident statement not found');
  return row;
}

export async function getReport(reportId: string): Promise<ReportView> {
  return toView(await getReportRow(reportId));
}

export async function listReports(caseId: string): Promise<ReportView[]> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('case_id', sql.NVarChar(100), caseId)
    .query<ReportRow>(`SELECT ${REPORT_COLUMNS} FROM fc_accident_reports WHERE case_id = @case_id ORDER BY created_at, id`);
  return r.recordset.map(toView);
}
