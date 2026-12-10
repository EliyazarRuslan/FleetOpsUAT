/**
 * fc_vehicle_voucher_forms persistence — digital Goldbell vouchers.
 *
 * All statements run on the write pool (getPool) and parameterise every value.
 * Lifecycle: DRAFT (fields editable, signatures collectable; after a signed
 * stage it carries that stage's interim PDF) → SIGNED (final PDF, immutable)
 * | VOID. Every mutation that requires DRAFT scopes the
 * status into its WHERE clause and returns null when nothing matched, so
 * callers can answer 409 without a separate read-then-write race.
 */
import { getPool, sql } from '@/lib/db';
import { stripServerOnlyKeys } from '@/lib/vehicleVouchers/rentalLegs';
import type { VehicleVoucherForm, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { findTemplate, JOB_COLUMNS, mapRow, RETURNING, SELECT_COLUMNS, UPLOAD_PATH, type VoucherRow } from './voucherRows';

export { findTemplate, parseFormData, parseSignatures } from './voucherRows';
export {
  addSignature, updateVoucherFormDataGuarded, SectionLockedError,
  type AddSignatureInput, type FormSaveMode, type GuardedUpdateResult,
} from './lockedWrites';

export interface CreateVoucherFormInput {
  voucherType: string;
  jobId?: string | null;
  vehicleNumber?: string | null;
  company?: string | null;
  formData: VoucherFormData;
  createdBy: { id: string; name: string | null };
}

/**
 * Insert a DRAFT voucher. Throws when `voucherType` is not a registry template
 * — routes pre-validate with {@link findTemplate} and answer 400.
 */
export async function createVoucherForm(
  input: CreateVoucherFormInput,
): Promise<VehicleVoucherForm> {
  if (!findTemplate(input.voucherType)) {
    throw new Error(`Unknown voucher type: ${input.voucherType}`);
  }

  const pool = await getPool();
  const result = await pool
    .request()
    .input('voucher_type', sql.NVarChar(40), input.voucherType)
    .input('job_id', sql.NVarChar(100), input.jobId ?? null)
    .input('vehicle_number', sql.NVarChar(50), input.vehicleNumber ?? null)
    .input('company', sql.NVarChar(255), input.company ?? null)
    .input('form_data', sql.NVarChar(sql.MAX), JSON.stringify(stripServerOnlyKeys(input.formData)))
    .input('created_by_mobile_user', sql.NVarChar(100), input.createdBy.id)
    .input('created_by_name', sql.NVarChar(200), input.createdBy.name ?? null)
    .query<VoucherRow>(`
      ${RETURNING.declare}
      INSERT INTO fc_vehicle_voucher_forms
        (voucher_type, status, job_id, vehicle_number, company, form_data,
         signatures, created_by_mobile_user, created_by_name, created_at)
      ${RETURNING.output}
      VALUES
        (@voucher_type, 'DRAFT', @job_id, @vehicle_number, @company, @form_data,
         '[]', @created_by_mobile_user, @created_by_name, GETDATE());
      ${RETURNING.select}
    `);

  return mapRow(result.recordset[0]);
}

/** Row plus the owning mobile user id (not part of the public form shape). */
export interface VoucherFormWithOwner {
  form: VehicleVoucherForm;
  createdByMobileUser: string | null;
  /**
   * The `signatures` column exactly as stored — the snapshot a guarded write
   * ({@link setInterimPdf}) compares, since re-serialising the parsed list
   * need not reproduce older rows byte-for-byte.
   */
  signaturesText: string | null;
}

export async function getVoucherFormWithOwner(
  id: number,
): Promise<VoucherFormWithOwner | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query<VoucherRow>(
      `SELECT v.*, ${JOB_COLUMNS} FROM fc_vehicle_voucher_forms v WHERE v.id = @id`,
    );

  const row = result.recordset[0];
  if (!row) return null;
  return { form: mapRow(row), createdByMobileUser: row.created_by_mobile_user, signaturesText: row.signatures };
}

export async function getVoucherForm(id: number): Promise<VehicleVoucherForm | null> {
  const found = await getVoucherFormWithOwner(id);
  return found?.form ?? null;
}

export interface ListVoucherFormsFilter {
  jobId?: string | null;
  createdByMobileUserId?: string | null;
  limit?: number;
}

/** Newest first. `limit` is clamped to 1–500 and inlined as an integer literal. */
export async function listVoucherForms(
  filter: ListVoucherFormsFilter = {},
): Promise<VehicleVoucherForm[]> {
  const pool = await getPool();
  const req = pool.request();
  const conditions: string[] = [];

  if (filter.jobId) {
    req.input('job_id', sql.NVarChar(100), filter.jobId);
    conditions.push('job_id = @job_id');
  }
  if (filter.createdByMobileUserId) {
    req.input('creator', sql.NVarChar(100), filter.createdByMobileUserId);
    conditions.push('created_by_mobile_user = @creator');
  }

  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 100), 1), 500);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await req.query<VoucherRow>(`
    SELECT TOP ${limit} ${SELECT_COLUMNS}
    FROM fc_vehicle_voucher_forms
    ${where}
    ORDER BY created_at DESC, id DESC
  `);

  return result.recordset.map(mapRow);
}

/** DRAFT → SIGNED with the rendered PDF. Null when missing or already final. */
export async function finalizeVoucher(
  id: number,
  pdfUrl: string,
): Promise<VehicleVoucherForm | null> {
  if (!UPLOAD_PATH.test(pdfUrl)) {
    throw new Error('PDF URL must be an /uploads/ path');
  }

  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('pdf_url', sql.NVarChar(500), pdfUrl)
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET status = 'SIGNED', pdf_url = @pdf_url,
          signed_at = GETDATE(), updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = 'DRAFT';
      ${RETURNING.select}
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

/**
 * Point a DRAFT at the PDF issued for its signed stages so far; the voucher
 * stays DRAFT (only {@link finalizeVoucher} signs it). Guarded on the exact
 * stored `signatures` text the PDF was rendered from, so an issue for an older
 * set can never land after one for a newer set. Null when the voucher is
 * missing, no longer a draft, or its signatures changed meanwhile (re-read).
 */
export async function setInterimPdf(
  id: number,
  pdfUrl: string,
  signaturesText: string | null,
): Promise<VehicleVoucherForm | null> {
  if (!UPLOAD_PATH.test(pdfUrl)) {
    throw new Error('PDF URL must be an /uploads/ path');
  }

  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('pdf_url', sql.NVarChar(500), pdfUrl)
    .input('signatures', sql.NVarChar(sql.MAX), signaturesText)
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET pdf_url = @pdf_url, updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = 'DRAFT'
        AND (signatures = @signatures OR (signatures IS NULL AND @signatures IS NULL));
      ${RETURNING.select}
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

/**
 * Void a DRAFT that nothing was signed on. Guarded by the stored `signatures`
 * text the caller read (as {@link setInterimPdf} is): a signature landing
 * meanwhile changes it and the void finds no row. Null when the voucher is
 * missing, no longer a draft, already issued, or was signed in between.
 */
export async function voidUnsignedDraft(id: number, signaturesText: string | null): Promise<VehicleVoucherForm | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('signatures', sql.NVarChar(sql.MAX), signaturesText)
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET status = 'VOID', updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = 'DRAFT' AND pdf_url IS NULL
        AND (signatures = @signatures OR (signatures IS NULL AND @signatures IS NULL));
      ${RETURNING.select}
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}
