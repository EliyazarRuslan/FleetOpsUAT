// SQL steps of the vendor quotation lifecycle (Task 2.9). Every statement is
// scoped by vendor_id and every value is a bound parameter. Write helpers run
// on the caller's transaction; `Exec` lets the DTO read run either in-tx
// (read-your-writes) or on the read pool (replays).
import { getReadPool, sql } from '@/lib/db';
import { toVendorQuotationDto, type VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { carryMarkup, customerLine, type MarkupFactor } from '@/lib/vendorPortal/markup';
import type { QuoteTotals } from '@/lib/vendorPortal/totals';
import { intOrNull, rows, strOrNull } from './sqlRows';
import { QUOTATION_INSERT_COLUMNS, insertedId, quotationHeaderRequest } from './quotationInsert';

export {
  DEFAULT_LOCK_TIMEOUT_MS, QuoteLockBusy, isLockContention, withAppLocks, withLockGuard, withQuoteJobLock, withQuoteLock,
} from './lifecycle.lock';
export type Exec = () => sql.Request;
export type RevisionAction = 'SUBMIT' | 'AMEND' | 'WITHDRAW' | 'SUPPLEMENTARY' | 'READY_RETURN';

/** Raised when the idempotency index rejects a revision row: a concurrent retry won. */
export class IdempotentReplay extends Error {
  constructor() {
    super('idempotent replay');
    this.name = 'IdempotentReplay';
  }
}

export const txExec = (tx: sql.Transaction): Exec => () => new sql.Request(tx);
export async function readExec(): Promise<Exec> {
  const pool = await getReadPool();
  return () => pool.request();
}

/** SQL Server unique-key violation (2627 constraint / 2601 index). */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } }; message?: unknown };
  const n = Number(e?.number ?? e?.originalError?.info?.number);
  if (n === 2627 || n === 2601) return true;
  return /duplicate key|UNIQUE KEY/i.test(String(e?.message ?? ''));
}

/**
 * This vendor's quotation as the vendor sees it; null when not theirs.
 * quotation_items reads here and in replaceItems are FORCESEEK: on a small
 * table the optimiser scans the clustered index, and inside a write
 * transaction that scan blocks on other quotations' uncommitted lines — two
 * submits on different quotes then deadlock (1205, answered "Busy"). The seek
 * index is ensured by the migration and required by hasVendorPortalSchema.
 */
export async function readVendorQuotation(
  exec: Exec,
  vendorId: string,
  quotationId: number,
): Promise<VendorQuotationDto | null> {
  const q = rows(
    await exec()
      .input('id', sql.Int, quotationId)
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT q.id, q.quotation_ref, q.kind, q.status, q.revision, q.subtotal, q.tax_amount,
               q.total_amount, q.rejection_reason, q.submitted_at, q.authorised_at, q.estimated_ready_at
        FROM quotations q
        INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
        WHERE q.id = @id AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId
      `),
  )[0];
  if (!q) return null;
  const items = rows(
    await exec()
      .input('id', sql.Int, quotationId)
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT qi.item_type, qi.description, qi.quantity, qi.unit_price, qi.total_price, qi.sort_order
        FROM quotation_items qi WITH (FORCESEEK)
        INNER JOIN quotations q ON q.id = qi.quotation_id
        WHERE qi.quotation_id = @id AND q.vendor_id = @vendorId
        ORDER BY qi.sort_order ASC, qi.id ASC
      `),
  );
  return toVendorQuotationDto(q, items);
}

/** Action an idempotency key was already used for on this vendor's quotation, or null. */
export async function findReplayForQuotation(
  exec: Exec,
  vendorId: string,
  quotationId: number,
  key: string,
): Promise<string | null> {
  const r = await exec()
    .input('id', sql.Int, quotationId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('key', sql.VarChar(64), key)
    .query(`
      SELECT TOP 1 r.action
      FROM quotation_revisions r
      INNER JOIN quotations q ON q.id = r.quotation_id
      INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
      WHERE r.quotation_id = @id AND r.idempotency_key = @key AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId
    `);
  const a = rows(r)[0]?.action;
  return a == null ? null : String(a).toUpperCase();
}

/** Quotation (and action) on this vendor's job an idempotency key was already used on, or null. */
export async function findReplayForJob(
  exec: Exec,
  vendorId: string,
  workshopJobId: string,
  key: string,
): Promise<{ quotationId: number; action: string } | null> {
  const r = await exec()
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('key', sql.VarChar(64), key)
    .query(`
      SELECT TOP 1 r.quotation_id, r.action
      FROM quotation_revisions r
      INNER JOIN quotations q ON q.id = r.quotation_id
      INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
      WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId AND r.idempotency_key = @key
    `);
  const row = rows(r)[0];
  const quotationId = intOrNull(row?.quotation_id);
  return quotationId == null ? null : { quotationId, action: String(row?.action ?? '').toUpperCase() };
}

export interface QuoteState {
  status: string;
  revision: number;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  workshopJobId: string;
  subtotal: number;
  initiator: number | null;
}

/** Unlocked snapshot of this vendor's quotation (pre-checks, routing restarts); null when the quotation or its job is not theirs. */
export async function readQuoteState(exec: Exec, vendorId: string, quotationId: number): Promise<QuoteState | null> {
  const r = await exec()
    .input('id', sql.Int, quotationId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      SELECT q.status, q.revision, q.kind, q.workshop_job_id, q.subtotal,
             COALESCE(q.released_by, wj.created_by_user_id) AS initiator
      FROM quotations q
      INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
      WHERE q.id = @id AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId
    `);
  const row = rows(r)[0];
  if (!row) return null;
  return {
    status: String(row.status ?? '').toUpperCase(),
    revision: Number(row.revision) || 0,
    kind: String(row.kind ?? '').toUpperCase() === 'SUPPLEMENTARY' ? 'SUPPLEMENTARY' : 'ORIGINAL',
    workshopJobId: String(row.workshop_job_id ?? ''),
    subtotal: Number(row.subtotal) || 0,
    initiator: intOrNull(row.initiator),
  };
}

/**
 * Replace the lines on submit / amend. The CCE's markup survives for lines the
 * vendor left unchanged (carryMarkup); new or changed lines start unpriced.
 */
export async function replaceItems(tx: sql.Transaction, quotationId: number, priced: QuoteTotals): Promise<void> {
  const previous = rows(
    await new sql.Request(tx)
      .input('quotationId', sql.Int, quotationId)
      .query('SELECT item_type, description, quantity, unit_price, markup_factor FROM quotation_items WITH (FORCESEEK) WHERE quotation_id = @quotationId'),
  ).map((r) => ({
    itemType: String(r.item_type ?? ''),
    description: String(r.description ?? ''),
    quantity: Number(r.quantity) || 0,
    unitPrice: Number(r.unit_price) || 0,
    markupFactor: r.markup_factor == null ? null : Number(r.markup_factor),
  }));
  await new sql.Request(tx)
    .input('quotationId', sql.Int, quotationId)
    .query('DELETE FROM quotation_items WHERE quotation_id = @quotationId');
  await insertItems(tx, quotationId, priced, carryMarkup(previous, priced.lines));
}

async function insertItems(
  tx: sql.Transaction, quotationId: number, priced: QuoteTotals, factors: readonly (MarkupFactor | null)[],
): Promise<void> {
  for (const [i, line] of priced.lines.entries()) {
    const factor = factors[i] ?? null;
    const customer = factor == null ? null : customerLine(line.unitPrice, line.quantity, factor);
    await new sql.Request(tx)
      .input('quotationId', sql.Int, quotationId)
      .input('itemType', sql.VarChar(20), line.itemType)
      .input('description', sql.NVarChar(500), line.description)
      .input('quantity', sql.Decimal(10, 2), line.quantity)
      .input('unitPrice', sql.Decimal(12, 2), line.unitPrice)
      .input('totalPrice', sql.Decimal(12, 2), line.totalPrice)
      .input('sortOrder', sql.Int, line.sortOrder)
      .input('markupFactor', sql.Decimal(4, 2), factor)
      .input('customerUnitPrice', sql.Decimal(12, 2), customer?.customerUnitPrice ?? null)
      .input('customerTotal', sql.Decimal(12, 2), customer?.customerTotal ?? null)
      .query(`
        INSERT INTO quotation_items (
          quotation_id, item_type, description, quantity, unit_price, total_price, sort_order,
          markup_factor, customer_unit_price, customer_total, created_at
        )
        VALUES (@quotationId, @itemType, @description, @quantity, @unitPrice, @totalPrice, @sortOrder,
                @markupFactor, @customerUnitPrice, @customerTotal, GETDATE())
      `);
  }
}

/** PENDING with the new totals, guarded by vendor + revision. Returns rows affected. */
export async function markSubmitted(
  tx: sql.Transaction,
  args: { quotationId: number; vendorId: string; revision: number; priced: QuoteTotals; notes: string | null },
): Promise<number> {
  const r = await new sql.Request(tx)
    .input('id', sql.Int, args.quotationId)
    .input('vendorId', sql.NVarChar(100), args.vendorId)
    .input('rev', sql.Int, args.revision)
    .input('subtotal', sql.Decimal(12, 2), args.priced.subtotal)
    .input('tax', sql.Decimal(12, 2), args.priced.taxAmount)
    .input('total', sql.Decimal(12, 2), args.priced.totalAmount)
    .input('notes', sql.NVarChar(sql.MAX), args.notes)
    .query(`
      UPDATE quotations
      SET status = 'PENDING', subtotal = @subtotal, tax_amount = @tax, total_amount = @total,
          revision = revision + 1, submitted_at = GETDATE(), draft_json = NULL,
          notes = COALESCE(@notes, notes), updated_at = GETDATE()
      WHERE id = @id AND vendor_id = @vendorId AND revision = @rev
    `);
  return r.rowsAffected?.[0] ?? 0;
}

export async function markWithdrawn(
  tx: sql.Transaction,
  args: { quotationId: number; vendorId: string; revision: number },
): Promise<number> {
  const r = await new sql.Request(tx)
    .input('id', sql.Int, args.quotationId)
    .input('vendorId', sql.NVarChar(100), args.vendorId)
    .input('rev', sql.Int, args.revision)
    .query(`
      UPDATE quotations
      SET status = 'WITHDRAWN', withdrawn_at = GETDATE(), revision = revision + 1, updated_at = GETDATE()
      WHERE id = @id AND vendor_id = @vendorId AND revision = @rev AND status = 'PENDING'
    `);
  return r.rowsAffected?.[0] ?? 0;
}

export async function saveDraftJson(
  tx: sql.Transaction,
  args: { quotationId: number; vendorId: string; revision: number; json: string },
): Promise<number> {
  const r = await new sql.Request(tx)
    .input('id', sql.Int, args.quotationId)
    .input('vendorId', sql.NVarChar(100), args.vendorId)
    .input('rev', sql.Int, args.revision)
    .input('json', sql.NVarChar(sql.MAX), args.json)
    .query(`
      UPDATE quotations SET draft_json = @json, updated_at = GETDATE()
      WHERE id = @id AND vendor_id = @vendorId AND revision = @rev
    `);
  return r.rowsAffected?.[0] ?? 0;
}

/** Revision row; a unique-key violation (idempotency index) becomes IdempotentReplay. */
export async function insertRevision(
  tx: sql.Transaction,
  args: { quotationId: number; revision: number; action: RevisionAction; snapshot: unknown; vendorUserId: string; key: string },
): Promise<void> {
  try {
    await new sql.Request(tx)
      .input('quotationId', sql.Int, args.quotationId)
      .input('revision', sql.Int, args.revision)
      .input('action', sql.VarChar(16), args.action)
      .input('snapshot', sql.NVarChar(sql.MAX), JSON.stringify(args.snapshot))
      .input('vendorUserId', sql.NVarChar(100), args.vendorUserId)
      .input('key', sql.VarChar(64), args.key)
      .query(`
        INSERT INTO quotation_revisions (quotation_id, revision, action, snapshot_json, vendor_user_id, idempotency_key, created_at)
        VALUES (@quotationId, @revision, @action, @snapshot, @vendorUserId, @key, GETDATE())
      `);
  } catch (error) {
    if (isUniqueViolation(error)) throw new IdempotentReplay();
    throw error;
  }
}

/** Supplementary withdrawn → the job goes back to ONGOING (only from ADDITIONAL_QUOTE). */
export async function resetJobFromAdditionalQuote(tx: sql.Transaction, vendorId: string, workshopJobId: string): Promise<void> {
  await new sql.Request(tx)
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      UPDATE workshop_jobs SET status = 'ONGOING', updated_at = GETDATE()
      WHERE id = @jobId AND vendor_id = @vendorId AND status = 'ADDITIONAL_QUOTE'
    `);
}

export interface VendorJobView {
  id: string;
  status: string;
  createdBy: number | null;
  workOrderNumber: string | null;
  vehicleNumber: string | null;
  customerName: string | null;
  quotations: { id: number; kind: string; status: string; releasedBy: number | null }[];
}

/**
 * This vendor's job and its quotations, read WITHOUT row locks; null when not
 * theirs. Vendor-side writers on a job are serialised by the
 * `vendor-quote-job:<id>` app lock, and approvals only move PENDING →
 * APPROVED/REJECTED (never create a PENDING), so a plain read is enough — and
 * taking no job/quotation-set locks keeps the projector's lock order
 * (quotation row → workshop_jobs row) deadlock-free. See lifecycle.lock.ts.
 */
export async function readVendorJob(tx: sql.Transaction, vendorId: string, workshopJobId: string): Promise<VendorJobView | null> {
  const job = rows(
    await new sql.Request(tx)
      .input('jobId', sql.NVarChar(100), workshopJobId)
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT wj.id, wj.status, wj.created_by_user_id, wj.work_order_number, v.vehicle_number, v.customer_name
        FROM workshop_jobs wj
        LEFT JOIN vehicles v ON v.id = wj.vehicle_id
        WHERE wj.id = @jobId AND wj.vendor_id = @vendorId
      `),
  )[0];
  if (!job) return null;
  const quotes = rows(
    await new sql.Request(tx)
      .input('jobId', sql.NVarChar(100), workshopJobId)
      .input('vendorId', sql.NVarChar(100), vendorId)
      .query(`
        SELECT q.id, q.kind, q.status, q.released_by
        FROM quotations q
        WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId
      `),
  );
  return {
    id: String(job.id),
    status: String(job.status ?? '').toUpperCase(),
    createdBy: intOrNull(job.created_by_user_id),
    workOrderNumber: strOrNull(job.work_order_number),
    vehicleNumber: strOrNull(job.vehicle_number),
    customerName: strOrNull(job.customer_name),
    quotations: quotes.map((q) => ({
      id: Number(q.id),
      kind: String(q.kind ?? '').toUpperCase(),
      status: String(q.status ?? '').toUpperCase(),
      releasedBy: intOrNull(q.released_by),
    })),
  };
}

/** New PENDING SUPPLEMENTARY quotation (shared column set: quotationInsert.ts) + its items. The caller flags the job last. */
export async function insertSupplementary(
  tx: sql.Transaction,
  args: { job: VendorJobView; vendorId: string; releasedBy: number | null; priced: QuoteTotals; notes: string | null },
): Promise<number> {
  const r = await quotationHeaderRequest(tx, args.job, args.vendorId, args.releasedBy)
    .input('subtotal', sql.Decimal(12, 2), args.priced.subtotal)
    .input('tax', sql.Decimal(12, 2), args.priced.taxAmount)
    .input('total', sql.Decimal(12, 2), args.priced.totalAmount)
    .input('notes', sql.NVarChar(sql.MAX), args.notes)
    .query(`
      INSERT INTO quotations (${QUOTATION_INSERT_COLUMNS})
      OUTPUT INSERTED.id
      VALUES (
        @ref, @jobId, @woNum, @regno, @customer,
        @subtotal, @tax, @total, 'PENDING', @notes, @releasedBy, GETDATE(), GETDATE(),
        @vendorId, 'SUPPLEMENTARY', 1, @releasedBy, NULL, GETDATE()
      )
    `);
  const id = insertedId(r, 'Supplementary quotation insert returned no id');
  await insertItems(tx, id, args.priced, []);
  return id;
}

/** The job's ORIGINAL was (re)submitted: its quotation status is PENDING again. Job row — write it last. */
export async function setJobQuotationPending(tx: sql.Transaction, vendorId: string, workshopJobId: string): Promise<void> {
  await new sql.Request(tx)
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      UPDATE workshop_jobs SET quotation_status = 'PENDING', updated_at = GETDATE()
      WHERE id = @jobId AND vendor_id = @vendorId
    `);
}

/** A supplementary is waiting for approval on this job (never reopens a closed job). */
export async function setJobAdditionalQuote(tx: sql.Transaction, vendorId: string, workshopJobId: string): Promise<void> {
  await new sql.Request(tx)
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query(`
      UPDATE workshop_jobs SET status = 'ADDITIONAL_QUOTE', updated_at = GETDATE()
      WHERE id = @jobId AND vendor_id = @vendorId AND status NOT IN ('COMPLETED', 'CANCELLED')
    `);
}
