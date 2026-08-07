/**
 * fc_vehicle_voucher_forms persistence — digital Goldbell vouchers.
 *
 * All statements run on the write pool (getPool) and parameterise every value.
 * Lifecycle: DRAFT (fields editable, signatures collectable) → SIGNED (PDF
 * generated, immutable) | VOID. Every mutation that requires DRAFT scopes the
 * status into its WHERE clause and returns null when nothing matched, so
 * callers can answer 409 without a separate read-then-write race.
 */
import { getPool, sql } from '@/lib/db';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import {
  voucherNoFromId,
  type VehicleVoucherForm,
  type VoucherFormData,
  type VoucherSignature,
  type VoucherStatus,
  type VoucherTypeId,
} from '@/lib/vehicleVouchers/types';

/** Same stored-XSS guard the mobile save route applies to photo URLs. */
const UPLOAD_PATH = /^\/(api\/)?uploads\//;

const SELECT_COLUMNS = `
  id, voucher_type, status, job_id, vehicle_number, company,
  form_data, signatures, pdf_url, created_by_mobile_user, created_by_name,
  created_at, updated_at, signed_at
`;

interface VoucherRow {
  id: number;
  voucher_type: string;
  status: string;
  job_id: string | null;
  vehicle_number: string | null;
  company: string | null;
  form_data: string | null;
  signatures: string | null;
  pdf_url: string | null;
  created_by_mobile_user: string | null;
  created_by_name: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  signed_at: Date | string | null;
}

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** Defensive: bad/missing JSON or a non-object shape → {}. */
export function parseFormData(raw: unknown): VoucherFormData {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: VoucherFormData = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Defensive: bad JSON, non-array shapes, or entries missing required keys → dropped. */
export function parseSignatures(raw: unknown): VoucherSignature[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry): VoucherSignature[] => {
      if (entry === null || typeof entry !== 'object') return [];
      const e = entry as Record<string, unknown>;
      if (typeof e.slotKey !== 'string' || typeof e.url !== 'string') return [];
      return [{
        slotKey: e.slotKey,
        name: typeof e.name === 'string' ? e.name : '',
        url: e.url,
        signedAt: typeof e.signedAt === 'string' ? e.signedAt : '',
      }];
    });
  } catch {
    return [];
  }
}

function normalizeStatus(raw: string): VoucherStatus {
  return raw === 'SIGNED' || raw === 'VOID' ? raw : 'DRAFT';
}

function mapRow(row: VoucherRow): VehicleVoucherForm {
  return {
    id: row.id,
    voucherNo: voucherNoFromId(row.id),
    voucherType: row.voucher_type as VoucherTypeId,
    status: normalizeStatus(row.status),
    jobId: row.job_id,
    vehicleNumber: row.vehicle_number,
    company: row.company,
    formData: parseFormData(row.form_data),
    signatures: parseSignatures(row.signatures),
    pdfUrl: row.pdf_url,
    createdByName: row.created_by_name,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.updated_at),
    signedAt: toIso(row.signed_at),
  };
}

/** Template lookup that answers null instead of throwing for unknown ids. */
export function findTemplate(voucherType: string) {
  try {
    return getVoucherTemplate(voucherType as VoucherTypeId) ?? null;
  } catch {
    return null;
  }
}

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
    .input('form_data', sql.NVarChar(sql.MAX), JSON.stringify(input.formData))
    .input('created_by_mobile_user', sql.NVarChar(100), input.createdBy.id)
    .input('created_by_name', sql.NVarChar(200), input.createdBy.name ?? null)
    .query<VoucherRow>(`
      INSERT INTO fc_vehicle_voucher_forms
        (voucher_type, status, job_id, vehicle_number, company, form_data,
         signatures, created_by_mobile_user, created_by_name, created_at)
      OUTPUT ${SELECT_COLUMNS.split(',').map((c) => `INSERTED.${c.trim()}`).join(', ')}
      VALUES
        (@voucher_type, 'DRAFT', @job_id, @vehicle_number, @company, @form_data,
         '[]', @created_by_mobile_user, @created_by_name, SYSUTCDATETIME())
    `);

  return mapRow(result.recordset[0]);
}

/** Row plus the owning mobile user id (not part of the public form shape). */
export interface VoucherFormWithOwner {
  form: VehicleVoucherForm;
  createdByMobileUser: string | null;
}

export async function getVoucherFormWithOwner(
  id: number,
): Promise<VoucherFormWithOwner | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query<VoucherRow>(
      `SELECT ${SELECT_COLUMNS} FROM fc_vehicle_voucher_forms WHERE id = @id`,
    );

  const row = result.recordset[0];
  if (!row) return null;
  return { form: mapRow(row), createdByMobileUser: row.created_by_mobile_user };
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

/**
 * Replace the whole form_data map. Returns null when the voucher is missing or
 * no longer DRAFT (caller answers 404/409).
 */
export async function updateVoucherFormData(
  id: number,
  formData: VoucherFormData,
  opts: { expectStatus: VoucherStatus } = { expectStatus: 'DRAFT' },
): Promise<VehicleVoucherForm | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('status', sql.NVarChar(10), opts.expectStatus)
    .input('form_data', sql.NVarChar(sql.MAX), JSON.stringify(formData))
    .query<VoucherRow>(`
      UPDATE fc_vehicle_voucher_forms
      SET form_data = @form_data, updated_at = SYSUTCDATETIME()
      OUTPUT ${SELECT_COLUMNS.split(',').map((c) => `INSERTED.${c.trim()}`).join(', ')}
      WHERE id = @id AND status = @status
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

export interface AddSignatureInput {
  slotKey: string;
  name: string;
  url: string;
  signedAt?: string;
}

/**
 * Append a signature (replacing any existing one for the same slot). Returns
 * null when the voucher is missing or not DRAFT; throws when `slotKey` is not
 * a slot on the voucher's template or `url` is not an /uploads/ path.
 *
 * Read-modify-write on the signatures JSON: a voucher is signed by one device
 * at a time, so the window is harmless.
 */
export async function addSignature(
  id: number,
  input: AddSignatureInput,
): Promise<VehicleVoucherForm | null> {
  if (!UPLOAD_PATH.test(input.url)) {
    throw new Error('Signature URL must be an /uploads/ path');
  }

  const existing = await getVoucherFormWithOwner(id);
  if (!existing) return null;
  if (existing.form.status !== 'DRAFT') return null;

  const template = findTemplate(existing.form.voucherType);
  if (!template) throw new Error(`Unknown voucher type: ${existing.form.voucherType}`);

  const slotExists = template.sections.some((section) =>
    section.signatures.some((slot) => slot.key === input.slotKey),
  );
  if (!slotExists) throw new Error(`Unknown signature slot: ${input.slotKey}`);

  const signature: VoucherSignature = {
    slotKey: input.slotKey,
    name: input.name,
    url: input.url,
    signedAt: input.signedAt ?? new Date().toISOString(),
  };
  const merged = [
    ...existing.form.signatures.filter((s) => s.slotKey !== input.slotKey),
    signature,
  ];

  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('signatures', sql.NVarChar(sql.MAX), JSON.stringify(merged))
    .query<VoucherRow>(`
      UPDATE fc_vehicle_voucher_forms
      SET signatures = @signatures, updated_at = SYSUTCDATETIME()
      OUTPUT ${SELECT_COLUMNS.split(',').map((c) => `INSERTED.${c.trim()}`).join(', ')}
      WHERE id = @id AND status = 'DRAFT'
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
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
      UPDATE fc_vehicle_voucher_forms
      SET status = 'SIGNED', pdf_url = @pdf_url,
          signed_at = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME()
      OUTPUT ${SELECT_COLUMNS.split(',').map((c) => `INSERTED.${c.trim()}`).join(', ')}
      WHERE id = @id AND status = 'DRAFT'
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

/** Null when the voucher is missing or already VOID. */
export async function voidVoucher(id: number): Promise<VehicleVoucherForm | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query<VoucherRow>(`
      UPDATE fc_vehicle_voucher_forms
      SET status = 'VOID', updated_at = SYSUTCDATETIME()
      OUTPUT ${SELECT_COLUMNS.split(',').map((c) => `INSERTED.${c.trim()}`).join(', ')}
      WHERE id = @id AND status <> 'VOID'
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}
