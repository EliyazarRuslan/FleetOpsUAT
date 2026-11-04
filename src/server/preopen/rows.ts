// Row-level reads of fc_preopen_checks / fc_preopen_actions shared by the
// pre-open read model and services (copied from damageBilling/assessmentRows).
// Every statement is parameterised; the row_version travels as
// CONVERT(VARCHAR(18), row_version, 1) ('0x…' hex), the drawer's single
// concurrency token. `lock` takes UPDLOCK + HOLDLOCK on the check row only
// (inside a pre-open transaction; lock order check → actions).
import { sql } from '@/lib/db';
import {
  ACTION_CATEGORIES, ACTION_SOURCES, ACTION_STATUSES, CHECK_STATUSES, CONSUMED_KINDS,
  type ActionCategory, type ActionSource, type ActionStatus, type CheckStatus, type ConsumedKind,
} from '@/lib/preopen/types';
import { intOrNull, iso, rows, strOrNull, type Row } from '@/server/vendorPortal/sqlRows';
import type { Exec } from './txn';

export interface PreopenCheckHeader {
  id: string;
  ref: string;
  voucherId: number;
  conditionId: string | null;
  vehicleNumber: string;
  status: CheckStatus;
  submittedBy: string | null;
  submittedByName: string | null;
  submittedAt: string | null;
  qcSignedBy: number | null;
  qcSignedByName: string | null;
  qcSignedAt: string | null;
  qcNote: string | null;
  /** Private-bucket URL; never sent to the client (views expose `pdfReady`). */
  qcPdfUrl: string | null;
  suggestedStatus: string | null;
  confirmedStatus: string | null;
  consumedByKind: ConsumedKind | null;
  consumedRef: string | null;
  consumedAt: string | null;
  lapsedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  rowVersion: string;
}

export interface PreopenActionRow {
  id: string;
  checkId: string;
  source: ActionSource;
  category: ActionCategory;
  label: string;
  fieldRef: string | null;
  markIds: string[];
  status: ActionStatus;
  assigneeNote: string | null;
  doneNote: string | null;
  waiveReason: string | null;
  doneBy: number | null;
  doneByName: string | null;
  doneAt: string | null;
  verifiedBy: number | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  workshopJobId: string | null;
  sort: number;
  createdBy: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** row_version strings compare case-insensitively ('0x…' hex). */
export const sameVersion = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase();

/** The stored code when it is in the vocabulary, else `fallback` (defensive against drifted rows). */
function oneOf<T extends string>(values: readonly T[], raw: unknown, fallback: T): T {
  const v = String(raw ?? '');
  return (values as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Defensive: bad JSON, a non-array or non-string entries → only the string ids (never throws). */
export function parseMarkIds(raw: unknown): string[] {
  try {
    const v: unknown = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const HEADER_COLUMNS = `
  SELECT c.id, c.ref, c.voucher_id, c.condition_id, c.vehicle_number, c.status,
         c.submitted_by, c.submitted_by_name, c.submitted_at,
         c.qc_signed_by_user_id, qu.full_name AS qc_signed_by_name, c.qc_signed_at, c.qc_note, c.qc_pdf_url,
         c.suggested_status, c.confirmed_status, c.consumed_by_kind, c.consumed_ref, c.consumed_at, c.lapsed_at,
         c.created_at, c.updated_at, CONVERT(VARCHAR(18), c.row_version, 1) AS row_version`;

export function mapHeader(r: Row): PreopenCheckHeader {
  return {
    id: String(r.id),
    ref: String(r.ref ?? ''),
    voucherId: Number(r.voucher_id),
    conditionId: strOrNull(r.condition_id),
    vehicleNumber: String(r.vehicle_number ?? ''),
    status: oneOf(CHECK_STATUSES, r.status, 'SUBMITTED'),
    submittedBy: strOrNull(r.submitted_by),
    submittedByName: strOrNull(r.submitted_by_name),
    submittedAt: iso(r.submitted_at),
    qcSignedBy: intOrNull(r.qc_signed_by_user_id),
    qcSignedByName: strOrNull(r.qc_signed_by_name),
    qcSignedAt: iso(r.qc_signed_at),
    qcNote: strOrNull(r.qc_note),
    qcPdfUrl: strOrNull(r.qc_pdf_url),
    suggestedStatus: strOrNull(r.suggested_status),
    confirmedStatus: strOrNull(r.confirmed_status),
    consumedByKind: r.consumed_by_kind == null ? null : oneOf(CONSUMED_KINDS, r.consumed_by_kind, 'OVERRIDE'),
    consumedRef: strOrNull(r.consumed_ref),
    consumedAt: iso(r.consumed_at),
    lapsedAt: iso(r.lapsed_at),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    rowVersion: String(r.row_version ?? ''),
  };
}

/** Header by id; `lock` takes UPDLOCK + HOLDLOCK on the check row (inside a transaction). */
export async function readHeader(exec: Exec, id: string, lock = false): Promise<PreopenCheckHeader | null> {
  const hint = lock ? ' WITH (UPDLOCK, HOLDLOCK)' : '';
  const r = rows(await exec().input('id', sql.NVarChar(100), id).query(`${HEADER_COLUMNS}
  FROM fc_preopen_checks c${hint}
  LEFT JOIN users qu ON qu.id = c.qc_signed_by_user_id
  WHERE c.id = @id`))[0];
  return r ? mapHeader(r) : null;
}

export function mapAction(r: Row): PreopenActionRow {
  return {
    id: String(r.id),
    checkId: String(r.check_id),
    source: oneOf(ACTION_SOURCES, r.source, 'MANUAL'),
    category: oneOf(ACTION_CATEGORIES, r.category, 'OTHER'),
    label: String(r.label ?? ''),
    fieldRef: strOrNull(r.field_ref),
    markIds: parseMarkIds(r.mark_ids),
    status: oneOf(ACTION_STATUSES, r.status, 'OPEN'),
    assigneeNote: strOrNull(r.assignee_note),
    doneNote: strOrNull(r.done_note),
    waiveReason: strOrNull(r.waive_reason),
    doneBy: intOrNull(r.done_by_user_id),
    doneByName: strOrNull(r.done_by_name),
    doneAt: iso(r.done_at),
    verifiedBy: intOrNull(r.verified_by_user_id),
    verifiedByName: strOrNull(r.verified_by_name),
    verifiedAt: iso(r.verified_at),
    workshopJobId: strOrNull(r.workshop_job_id),
    sort: Number(r.sort ?? 0),
    createdBy: intOrNull(r.created_by_user_id),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

/** A check's actions in display order, with the doer and verifier names. */
export async function readActions(exec: Exec, checkId: string): Promise<PreopenActionRow[]> {
  return rows(await exec().input('check_id', sql.NVarChar(100), checkId).query(`
    SELECT a.id, a.check_id, a.source, a.category, a.label, a.field_ref, a.mark_ids, a.status,
           a.assignee_note, a.done_note, a.waive_reason,
           a.done_by_user_id, du.full_name AS done_by_name, a.done_at,
           a.verified_by_user_id, vu.full_name AS verified_by_name, a.verified_at,
           a.workshop_job_id, a.sort, a.created_by_user_id, a.created_at, a.updated_at
    FROM fc_preopen_actions a
    LEFT JOIN users du ON du.id = a.done_by_user_id
    LEFT JOIN users vu ON vu.id = a.verified_by_user_id
    WHERE a.check_id = @check_id
    ORDER BY a.sort, a.created_at, a.id`)).map(mapAction);
}
