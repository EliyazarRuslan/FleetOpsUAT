// Prep / QC / All queues for /pre-open (spec 2026-11-02 §5–§6), read pool.
// One paged list query, one badge-count query and the "unlogged" safety net:
// SIGNED pre-open vouchers with no check row, i.e. a generate whose
// ensurePreopenCheck failed. The page offers to create the check from each one
// (POST /api/pre-open { voucherId }, which reuses ensurePreopenCheck).
// Status lists come from constants; every user value (status, q, paging) is bound.
import { sql } from '@/lib/db';
import { PREOPEN_VOUCHER_TYPE, type CheckStatus } from '@/lib/preopen/types';
import { escapeLike } from '@/lib/vehicleLocate';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { voucherNoFromId } from '@/lib/vehicleVouchers/types';
import { normalizePlate } from '@/server/vehicleCondition/rows';
import { iso, rows, strOrNull, type Row } from '@/server/vendorPortal/sqlRows';
import { PreopenError } from './errors';
import { hasPreopenQcSchema } from './schema';

type Pool = { request: () => sql.Request };

export const PREOPEN_PAGE_SIZE = 25;
export const UNLOGGED_LIMIT = 20;

export const PREOPEN_TABS = ['prep', 'qc', 'all'] as const;
export type PreopenTab = (typeof PREOPEN_TABS)[number];

/** Prep queue: still being worked (QC_FAILED goes back to prep). */
export const PREP_STATUSES = ['SUBMITTED', 'IN_PREP', 'QC_FAILED'] as const satisfies readonly CheckStatus[];
/** QC queue: every action done or waived, awaiting the QC Lead. */
export const QC_STATUSES = ['READY_FOR_QC'] as const satisfies readonly CheckStatus[];

export interface PreopenListQuery {
  tab: PreopenTab;
  /** `all` tab only. */
  status?: CheckStatus;
  q?: string;
  page: number;
}

export interface PreopenListRow {
  id: string;
  ref: string;
  plate: string;
  status: CheckStatus;
  submittedByName: string | null;
  submittedAt: string | null;
  updatedAt: string | null;
  qcSignedAt: string | null;
  actionCount: number;
  /** OPEN + IN_PROGRESS actions. */
  pendingCount: number;
  /** Actions sent to a workshop job. */
  workshopCount: number;
}

export interface UnloggedVoucher {
  voucherId: number;
  voucherNo: string;
  plate: string;
  signedAt: string | null;
  createdByName: string | null;
}

export interface PreopenListPage {
  rows: PreopenListRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { prep: number; qc: number };
  unlogged: UnloggedVoucher[];
}

const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ');

const TAB_SQL: Record<Exclude<PreopenTab, 'all'>, string> = {
  prep: `c.status IN (${inList(PREP_STATUSES)})`,
  qc: `c.status IN (${inList(QC_STATUSES)})`,
};

const contains = (value: string): string => `%${escapeLike(value)}%`;

/** WHERE clause for the query; binds its values on `req`. */
function whereSql(req: sql.Request, q: PreopenListQuery): string {
  const parts: string[] = [];
  if (q.tab !== 'all') parts.push(TAB_SQL[q.tab]);
  else if (q.status) {
    req.input('status', sql.VarChar(16), q.status);
    parts.push('c.status = @status');
  }
  const term = (q.q ?? '').trim();
  if (term) {
    const plate = normalizePlate(normalizeVehiclePlate(term));
    req.input('q_ref', sql.NVarChar(60), contains(term.toUpperCase()));
    if (plate) {
      req.input('q_plate', sql.NVarChar(60), contains(plate));
      parts.push('(c.vehicle_number LIKE @q_plate OR c.ref LIKE @q_ref)');
    } else {
      parts.push('c.ref LIKE @q_ref');
    }
  }
  return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
}

function mapRow(r: Row): PreopenListRow {
  return {
    id: String(r.id),
    ref: String(r.ref ?? ''),
    plate: String(r.vehicle_number ?? ''),
    status: String(r.status) as CheckStatus,
    submittedByName: strOrNull(r.submitted_by_name),
    submittedAt: iso(r.submitted_at),
    updatedAt: iso(r.updated_at),
    qcSignedAt: iso(r.qc_signed_at),
    actionCount: Number(r.action_count) || 0,
    pendingCount: Number(r.pending_count) || 0,
    workshopCount: Number(r.workshop_count) || 0,
  };
}

function mapUnlogged(r: Row): UnloggedVoucher {
  const voucherId = Number(r.id);
  return {
    voucherId,
    voucherNo: voucherNoFromId(voucherId),
    plate: normalizePlate(normalizeVehiclePlate(String(r.vehicle_number ?? ''))),
    signedAt: iso(r.signed_at),
    createdByName: strOrNull(r.created_by_name),
  };
}

function listPage(pool: Pool, q: PreopenListQuery) {
  const req = pool.request()
    .input('offset', sql.Int, (q.page - 1) * PREOPEN_PAGE_SIZE)
    .input('page_size', sql.Int, PREOPEN_PAGE_SIZE);
  return req.query(`
    SELECT c.id, c.ref, c.vehicle_number, c.status, c.submitted_by_name, c.submitted_at, c.updated_at, c.qc_signed_at,
           ac.action_count, ac.pending_count, ac.workshop_count, COUNT(*) OVER () AS total_count
    FROM fc_preopen_checks c
    OUTER APPLY (SELECT COUNT(*) AS action_count,
                        SUM(CASE WHEN a.status IN ('OPEN', 'IN_PROGRESS') THEN 1 ELSE 0 END) AS pending_count,
                        SUM(CASE WHEN a.workshop_job_id IS NOT NULL THEN 1 ELSE 0 END) AS workshop_count
                 FROM fc_preopen_actions a WHERE a.check_id = c.id) ac
    ${whereSql(req, q)}
    ORDER BY c.updated_at DESC, c.id DESC
    OFFSET @offset ROWS FETCH NEXT @page_size ROWS ONLY`);
}

function badgeCounts(pool: Pool) {
  return pool.request().query(`
    SELECT SUM(CASE WHEN status IN (${inList(PREP_STATUSES)}) THEN 1 ELSE 0 END) AS prep_count,
           SUM(CASE WHEN status IN (${inList(QC_STATUSES)}) THEN 1 ELSE 0 END) AS qc_count
    FROM fc_preopen_checks
    WHERE status IN (${inList([...PREP_STATUSES, ...QC_STATUSES])})`);
}

/** SIGNED pre-open vouchers with no check row (a failed generate hook), newest first. */
function unloggedVouchers(pool: Pool) {
  return pool.request()
    .input('unlogged_limit', sql.Int, UNLOGGED_LIMIT)
    .input('voucher_type', sql.NVarChar(40), PREOPEN_VOUCHER_TYPE)
    .query(`
      SELECT TOP (@unlogged_limit) v.id, v.vehicle_number, v.signed_at, v.created_by_name
      FROM fc_vehicle_voucher_forms v
      LEFT JOIN fc_preopen_checks c ON c.voucher_id = v.id
      WHERE v.voucher_type = @voucher_type AND v.status = 'SIGNED' AND c.id IS NULL
      ORDER BY v.signed_at DESC, v.id DESC`);
}

export async function listChecks(pool: Pool, q: PreopenListQuery): Promise<PreopenListPage> {
  if (!(await hasPreopenQcSchema(pool))) throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
  const [data, counts, unlogged] = await Promise.all([listPage(pool, q), badgeCounts(pool), unloggedVouchers(pool)]);
  const page = rows(data);
  const c = rows(counts)[0] ?? {};
  return {
    rows: page.map(mapRow),
    total: page.length ? Number(page[0].total_count) || 0 : 0,
    page: q.page,
    pageSize: PREOPEN_PAGE_SIZE,
    counts: { prep: Number(c.prep_count) || 0, qc: Number(c.qc_count) || 0 },
    unlogged: rows(unlogged).map(mapUnlogged),
  };
}
