/**
 * fc_vehicle_voucher_forms row mapping + JSON column parsing, shared by the
 * store and its transactional writers (lockedWrites.ts).
 *
 * Statements select `*` so `section_locks` (added by the vehicle-condition
 * migration) is read when present without breaking an environment that has
 * not run it yet. Writes return their row trigger-safely (see RETURNING).
 */
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import { isPreopenTemplateId, lookupTemplate } from '@/lib/vehicleVouchers/catalog';
import { isNoReplacementDecision, voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import { isReturnOnlyJob } from '@/lib/jobMarking/returnOnly';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { pendingSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { findVoucherTemplate, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import {
  voucherNoFromId,
  type VehicleVoucherForm,
  type VoucherFormData,
  type VoucherSignature,
  type VoucherStatus,
  type VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import { parseSectionLocks } from '@/server/vehicleCondition/store.write';
import { isInterimPdfFor } from './pdfUrl';

/** Same stored-XSS guard the mobile save route applies to photo URLs. */
export const UPLOAD_PATH = /^\/(api\/)?uploads\//;

/** Every column (schema-tolerant — see the module doc). */
export const SELECT_COLUMNS = '*';
/**
 * Trigger-safe "return the written row": a bare OUTPUT clause fails on a table
 * with an enabled trigger (SQL Server error 334), so writes OUTPUT only the id
 * INTO a table variable and the same batch re-selects the row by id:
 *   `${declare} UPDATE … ${output} WHERE …; ${select}`
 * The SELECT is the batch's only result set, so `recordset` is the row.
 */
/**
 * The voucher's job scope, visits and replacement decision, read with the row
 * (alias `v`) so every returned voucher knows which stages its form leaves out
 * (voucherTemplateOf): the replacement ones (decision None) and the collection
 * ones (a return-only job).
 */
export const JOB_COLUMNS = [
  '(SELECT TOP 1 j.job_scope FROM fc_detailing_jobs j WHERE j.id = v.job_id) AS job_scope',
  '(SELECT TOP 1 j.workshop_scopes FROM fc_detailing_jobs j WHERE j.id = v.job_id) AS job_workshop_scopes',
  '(SELECT TOP 1 j.replacement_decision FROM fc_detailing_jobs j WHERE j.id = v.job_id) AS job_replacement_decision',
].join(', ');

export const RETURNING = {
  declare: 'DECLARE @out TABLE (id INT NOT NULL);',
  output: 'OUTPUT INSERTED.id INTO @out (id)',
  select: `SELECT v.*, ${JOB_COLUMNS} FROM fc_vehicle_voucher_forms v INNER JOIN @out o ON o.id = v.id;`,
} as const;

export interface VoucherRow {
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
  /** Present only after the vehicle-condition migration. */
  section_locks?: string | null;
  /** Customer copy stamp (vehicle-condition migration). */
  sent_at?: Date | string | null;
  sent_to?: string | null;
  /** The job's replacement decision (JOB_COLUMNS), when the statement reads it. */
  job_replacement_decision?: string | null;
  /** The job's scope and its visits' JSON (JOB_COLUMNS), when the statement reads them. */
  job_scope?: string | null;
  job_workshop_scopes?: string | null;
}

/** "a@x.sg, b@y.sg" → ["a@x.sg", "b@y.sg"]; anything else → []. */
export function parseSentTo(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3);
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
const SHA256_HEX = /^[0-9a-f]{64}$/;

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
        ...(typeof e.clientSignatureId === 'string' ? { clientSignatureId: e.clientSignatureId } : {}),
        ...(typeof e.sha256 === 'string' && SHA256_HEX.test(e.sha256) ? { sha256: e.sha256 } : {}),
      }];
    });
  } catch {
    return [];
  }
}

function normalizeStatus(raw: string): VoucherStatus {
  return raw === 'SIGNED' || raw === 'VOID' ? raw : 'DRAFT';
}

/**
 * Whether the stored PDF shows every signature: a SIGNED voucher's final PDF,
 * or a DRAFT's interim PDF issued for exactly its signatures — the same
 * signature check the send route's PDF_OUT_OF_DATE reads (`isInterimPdfFor`).
 */
export function pdfIsCurrent(form: Pick<VehicleVoucherForm, 'id' | 'status' | 'pdfUrl' | 'signatures'>): boolean {
  if (!form.pdfUrl) return false;
  if (form.status === 'SIGNED') return true;
  if (form.status !== 'DRAFT' || form.signatures.length === 0) return false;
  return isInterimPdfFor(form.id, form.signatures, form.pdfUrl);
}

export function mapRow(row: VoucherRow): VehicleVoucherForm {
  const form: VehicleVoucherForm = {
    id: row.id,
    voucherNo: voucherNoFromId(row.id),
    voucherType: row.voucher_type,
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
    sectionLocks: parseSectionLocks(row.section_locks),
    sentAt: toIso(row.sent_at ?? null),
    sentTo: parseSentTo(row.sent_to),
  };
  const trim = {
    ...(isNoReplacementDecision(row.job_replacement_decision) ? { noReplacement: true } : {}),
    ...(returnOnlyRow(row) ? { returnOnly: true } : {}),
  };
  return {
    ...form,
    pdfCurrent: pdfIsCurrent(form) && !awaitsFinalPdf(form, trim),
    ...trim,
  };
}

/** The voucher's job only brings a vehicle back (no job, or the columns not read = no). */
function returnOnlyRow(row: VoucherRow): boolean {
  if (!row.job_id || (row.job_scope === undefined && row.job_workshop_scopes === undefined)) return false;
  return isReturnOnlyJob({ jobScope: row.job_scope, visits: normalizeWorkshopScopes(row.job_workshop_scopes ?? null) });
}

/**
 * A DRAFT with every stage of its form signed is waiting for its final PDF,
 * so its interim one is not current (the phone offers "Issue PDF"). Happens
 * when an exchange form drops stages (replacement / collection) after they were pending.
 */
function awaitsFinalPdf(form: VehicleVoucherForm, trim: Pick<VehicleVoucherForm, 'noReplacement' | 'returnOnly'>): boolean {
  if (form.status !== 'DRAFT' || form.signatures.length === 0) return false;
  const template = voucherTemplateOf(findTemplate(form.voucherType), trim);
  return template !== null && pendingSignatureSections(template, form.signatures).length === 0;
}

/**
 * Template for a stored `voucher_type` (damage billing fields per flag), or
 * null for a voucher saved on a removed form — never throws. Resolves the
 * pre-open template whatever its flag says, so existing records keep
 * rendering; creation is gated at the route.
 */
export function findTemplate(voucherType: string): VoucherTemplate | null {
  const template = isPreopenTemplateId(voucherType) ? lookupTemplate(voucherType) : findVoucherTemplate(voucherType);
  if (!template) return null;
  return damageBillingEnabled() ? withDamageBillingFields(template, true) : template;
}

