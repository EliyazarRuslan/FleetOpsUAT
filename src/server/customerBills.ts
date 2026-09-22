/**
 * Data access for customer bills (Module F — Claims / Billing / Incentives).
 *
 * A bill aggregates one or more billable lines (sourced from approved claims,
 * existing charges, or ad-hoc entries) into a single document that flows
 * through an approval workflow: DRAFT → SUBMITTED → APPROVED → BILLED → PAID
 * (with REJECTED / CANCELLED as off-ramps). On BILLED, each line is materialised
 * into a `fc_customer_charges` row so downstream billing stays coherent.
 *
 * Tables (pre-existing):
 *   - fc_customer_bills        one row per bill (header + status + money)
 *   - fc_customer_bill_lines   one row per line (claim / charge / ad-hoc)
 *
 * MONEY CONVENTION: DECIMAL(12,2) SGD numbers (e.g. 12.34 = S$12.34), never
 * integer cents. Totals are derived from line `total_price` via the shared
 * `money.ts` helpers so GST is computed identically everywhere.
 *
 * All SQL is parameterized; status transitions are guarded (throw on a wrong
 * source state) so each transition is one-way. Multi-write operations run in a
 * `sql.Transaction`. Mirrors `workshopQuotations.ts` / `customerClaims.ts` for
 * DTO mapping, ref minting, and the workflow `startInstance` hook contract.
 */
import { getPool, getReadPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { computeGst, computeTotals, sumLineTotals } from '@/server/money';
import { promoteClaimToCharge } from '@/server/customerClaims';
import { insertCharge, type ChargeExecutor } from '@/server/customerCharges';
import { getInstanceForObject, startInstance } from '@/server/workflow';
import type { WorkflowObjectType } from '@/server/workflow';

/**
 * Workflow object type for bills. The `WorkflowObjectType` union does not yet
 * include 'CUSTOMER_BILL' — that edit lands with the integration agent (Layer
 * X). We use the string literal and cast at the call sites so this module
 * compiles standalone; once the union is widened the cast becomes a no-op.
 */
const BILL_OBJECT_TYPE = 'CUSTOMER_BILL' as WorkflowObjectType;

/** Standard envelope for callers that want a typed result wrapper. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export type BillStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'BILLED'
  | 'PAID'
  | 'REJECTED'
  | 'CANCELLED';

export type BillLineSourceKind = 'CLAIM' | 'CHARGE' | 'ADHOC';

export interface BillLineDto {
  id: number;
  sourceKind: BillLineSourceKind;
  claimId: string | null;
  chargeId: string | null;
  description: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  sortOrder: number;
}

export interface CustomerBillDto {
  id: number;
  billRef: string;
  customerCode: string | null;
  customerName: string | null;
  status: BillStatus;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes: string | null;
  createdByUserId: number | null;
  submittedAt: string | null;
  approvedByUserId: number | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  billedAt: string | null;
  paidAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Open workflow instance status for this bill, when one exists. */
  workflowStatus: string | null;
  lines: BillLineDto[];
}

/** Input for a single bill line on create / append. */
export interface NewBillLine {
  sourceKind: BillLineSourceKind;
  claimId?: string | null;
  chargeId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface CreateBillInput {
  customerCode: string;
  customerName: string;
  lines: NewBillLine[];
  notes?: string | null;
}

export interface ListBillsFilters {
  status?: BillStatus;
  customerCode?: string;
  from?: string;
  to?: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

const BILL_COLUMNS = `
  id, bill_ref, customer_code, customer_name, status,
  subtotal, tax_amount, total_amount, notes, created_by_user_id,
  submitted_at, approved_by_user_id, approved_at, rejection_reason,
  billed_at, paid_at, created_at, updated_at
`;

function isoOrNull(value: any): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

function mapLine(row: any): BillLineDto {
  return {
    id: Number(row.id),
    sourceKind: row.source_kind as BillLineSourceKind,
    claimId: row.claim_id ?? null,
    chargeId: row.charge_id ?? null,
    description: row.description ?? null,
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    totalPrice: Number(row.total_price),
    sortOrder: Number(row.sort_order),
  };
}

function mapBill(row: any, lines: BillLineDto[], workflowStatus: string | null): CustomerBillDto {
  return {
    id: Number(row.id),
    billRef: row.bill_ref,
    customerCode: row.customer_code ?? null,
    customerName: row.customer_name ?? null,
    status: row.status as BillStatus,
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    totalAmount: Number(row.total_amount),
    notes: row.notes ?? null,
    createdByUserId: row.created_by_user_id == null ? null : Number(row.created_by_user_id),
    submittedAt: isoOrNull(row.submitted_at),
    approvedByUserId: row.approved_by_user_id == null ? null : Number(row.approved_by_user_id),
    approvedAt: isoOrNull(row.approved_at),
    rejectionReason: row.rejection_reason ?? null,
    billedAt: isoOrNull(row.billed_at),
    paidAt: isoOrNull(row.paid_at),
    createdAt: isoOrNull(row.created_at),
    updatedAt: isoOrNull(row.updated_at),
    workflowStatus,
    lines,
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/** Round a SGD decimal to 2dp (matches the money helpers' rounding). */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** `YYYYMMDD` stamp for the current Singapore day. */
function todayStamp(): string {
  return todaySg().replace(/-/g, '');
}

/** Detect a SQL Server unique-constraint violation (2627 / 2601). */
function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { number?: number; code?: string; message?: string };
  if (e.number === 2627 || e.number === 2601) return true;
  if (
    e.code === 'EREQUEST' &&
    typeof e.message === 'string' &&
    (e.message.includes('UNIQUE') || e.message.includes('duplicate key'))
  ) {
    return true;
  }
  return false;
}

/**
 * Generate the next `bill_ref` (`BILL-YYYYMMDD-NNNN`) for today by counting
 * existing same-day rows. Mirrors the CC-/CLM- per-day generators.
 *
 * Not collision-proof under concurrency — `createBill` retries on a unique
 * violation against the `bill_ref` unique constraint.
 */
async function generateBillRef(executor: ChargeExecutor): Promise<string> {
  const stamp = todayStamp();
  const seqResult = await executor
    .request()
    .input('stamp', sql.NVarChar(20), stamp)
    .query(`
      SELECT COUNT(*) AS cnt FROM fc_customer_bills
      WHERE CONVERT(varchar(8), created_at, 112) = @stamp
    `);
  const seq = Number(seqResult.recordset[0]?.cnt ?? 0) + 1;
  return `BILL-${stamp}-${String(seq).padStart(4, '0')}`;
}

/** Load all lines for a bill (ordered) using the given executor. */
async function loadLines(executor: ChargeExecutor, billId: number): Promise<BillLineDto[]> {
  const result = await executor
    .request()
    .input('billId', sql.Int, billId)
    .query(`
      SELECT id, bill_id, source_kind, claim_id, charge_id, description,
             quantity, unit_price, total_price, sort_order, created_at
      FROM fc_customer_bill_lines
      WHERE bill_id = @billId
      ORDER BY sort_order ASC, id ASC
    `);
  return result.recordset.map(mapLine);
}

/** Read the open workflow instance status for a bill, swallowing errors. */
async function loadWorkflowStatus(billId: number): Promise<string | null> {
  try {
    const instance = await getInstanceForObject(BILL_OBJECT_TYPE, String(billId));
    return instance?.status ?? null;
  } catch (error) {
    console.error('Failed to load workflow status for bill', billId, error);
    return null;
  }
}

/**
 * List bills matching the given filters, newest first. Lines are batched into a
 * single follow-up query and attached in memory.
 */
export async function listBills(filters: ListBillsFilters): Promise<CustomerBillDto[]> {
  const pool = await getReadPool();
  const req = pool.request();
  const conditions: string[] = ['1=1'];

  if (filters.status) {
    conditions.push('status = @status');
    req.input('status', sql.VarChar(20), filters.status);
  }
  if (filters.customerCode) {
    conditions.push('customer_code = @customerCode');
    req.input('customerCode', sql.NVarChar(50), filters.customerCode);
  }
  if (filters.from) {
    conditions.push('created_at >= @from');
    req.input('from', sql.DateTime2, new Date(filters.from));
  }
  if (filters.to) {
    conditions.push('created_at <= @to');
    req.input('to', sql.DateTime2, new Date(filters.to));
  }

  const where = conditions.join(' AND ');
  const billsResult = await req.query(`
    SELECT ${BILL_COLUMNS}
    FROM fc_customer_bills
    WHERE ${where}
    ORDER BY created_at DESC, id DESC
  `);
  if (billsResult.recordset.length === 0) return [];

  const billIds: number[] = billsResult.recordset.map((r) => Number(r.id));
  const linesByBill = await loadLinesForBills(pool, billIds);

  return billsResult.recordset.map((row) =>
    mapBill(row, linesByBill.get(Number(row.id)) ?? [], null),
  );
}

/** Batched line lookup for a set of bill ids → map keyed by bill id. */
async function loadLinesForBills(
  pool: sql.ConnectionPool,
  billIds: number[],
): Promise<Map<number, BillLineDto[]>> {
  const byBill = new Map<number, BillLineDto[]>();
  if (billIds.length === 0) return byBill;

  const req = pool.request();
  const params = billIds.map((id, i) => {
    const name = `b${i}`;
    req.input(name, sql.Int, id);
    return `@${name}`;
  });

  const result = await req.query(`
    SELECT id, bill_id, source_kind, claim_id, charge_id, description,
           quantity, unit_price, total_price, sort_order, created_at
    FROM fc_customer_bill_lines
    WHERE bill_id IN (${params.join(', ')})
    ORDER BY sort_order ASC, id ASC
  `);

  for (const row of result.recordset) {
    const billId = Number(row.bill_id);
    const list = byBill.get(billId) ?? [];
    byBill.set(billId, [...list, mapLine(row)]);
  }
  return byBill;
}

/** Single bill (with lines + open workflow instance status) by id, or null. */
export async function getBillById(id: number): Promise<CustomerBillDto | null> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`SELECT ${BILL_COLUMNS} FROM fc_customer_bills WHERE id = @id`);
  if (result.recordset.length === 0) return null;

  const [lines, workflowStatus] = await Promise.all([loadLines(pool, id), loadWorkflowStatus(id)]);

  return mapBill(result.recordset[0], lines, workflowStatus);
}

/** Build a persisted line shape (with computed total) from a NewBillLine. */
function lineWithTotal(line: NewBillLine): { line: NewBillLine; totalPrice: number } {
  const totalPrice = round2(line.quantity * line.unitPrice);
  return { line, totalPrice };
}

/** Source rows are locked before a separate membership read, so concurrent
 * creators/attachers cannot both reserve a source. All amounts come from that
 * locked row. Sorting source acquisition also keeps lock order deterministic.
 */
async function prepareLines(executor: ChargeExecutor, customerCode: string, lines: NewBillLine[]) {
  const prepared: { line: NewBillLine; totalPrice: number }[] = new Array(lines.length);
  const seen = new Set<string>();
  const ordered = lines.map((line, index) => ({ line, index })).sort((a, b) =>
    `${a.line.sourceKind}:${a.line.claimId ?? a.line.chargeId ?? ''}`.localeCompare(`${b.line.sourceKind}:${b.line.claimId ?? b.line.chargeId ?? ''}`),
  );
  async function prepareSource(supplied: NewBillLine, index: number): Promise<void> {
    if (supplied.sourceKind === 'ADHOC') {
      if (supplied.claimId || supplied.chargeId) throw new Error('ADHOC lines cannot reference a source');
      prepared[index] = lineWithTotal(supplied);
      return;
    }
    const isClaim = supplied.sourceKind === 'CLAIM';
    const sourceId = isClaim ? supplied.claimId : supplied.chargeId;
    if (!sourceId || (isClaim ? supplied.chargeId : supplied.claimId)) throw new Error('Invalid bill source');
    // Identifiers and status fragments are fixed constants, never caller input.
    const sourceSql = isClaim
      ? `SELECT id, status, customer_code, amount, category, claim_ref FROM fc_customer_claims WITH (UPDLOCK, HOLDLOCK) WHERE id = @sourceId`
      : `SELECT id, status, customer_code, amount, description, claim_id FROM fc_customer_charges WITH (UPDLOCK, HOLDLOCK) WHERE id = @sourceId`;
    const sourceResult = await executor.request().input('sourceId', sql.NVarChar(100), sourceId).query(sourceSql);
    const source = sourceResult.recordset[0];
    if (!source || source.status !== (isClaim ? 'APPROVED' : 'DRAFT')) {
      throw new Error(`Source ${sourceId} is not APPROVED or is already attached to an active bill (or charge is not DRAFT)`);
    }
    const key = `${supplied.sourceKind}:${source.id}`;
    if (seen.has(key)) throw new Error('Source is already attached in this bill');
    seen.add(key);
    if (!source.customer_code || source.customer_code !== customerCode) throw new Error('Source customer does not match bill customer');
    const membership = await executor.request()
      .input('claimId', sql.NVarChar(100), isClaim ? sourceId : source.claim_id ?? null)
      .input('chargeId', sql.NVarChar(100), isClaim ? null : sourceId)
      .query(`SELECT TOP 1 l.id FROM fc_customer_bill_lines l
        JOIN fc_customer_bills b ON b.id = l.bill_id
        WHERE (l.claim_id = @claimId OR l.charge_id = @chargeId)
          AND b.status NOT IN ('REJECTED', 'CANCELLED')`);
    if (membership.recordset.length) throw new Error(`Source ${sourceId} is already attached to an active bill`);
    const amount = Number(source.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid source amount');
    prepared[index] = lineWithTotal({
      sourceKind: supplied.sourceKind,
      claimId: isClaim ? source.id : null,
      chargeId: isClaim ? null : source.id,
      description: isClaim ? `${source.category} claim ${source.claim_ref}` : source.description ?? supplied.description,
      quantity: 1,
      unitPrice: amount,
    });
  }
  await ordered.reduce((previous, item) => previous.then(() => prepareSource(item.line, item.index)), Promise.resolve());
  return prepared;
}

/** Insert a single bill line using the given transaction executor. */
async function insertLine(
  executor: ChargeExecutor,
  billId: number,
  line: NewBillLine,
  totalPrice: number,
  sortOrder: number,
): Promise<void> {
  await executor
    .request()
    .input('billId', sql.Int, billId)
    .input('sourceKind', sql.VarChar(20), line.sourceKind)
    .input('claimId', sql.NVarChar(100), line.claimId ?? null)
    .input('chargeId', sql.NVarChar(100), line.chargeId ?? null)
    .input('description', sql.NVarChar(1000), line.description ?? null)
    .input('quantity', sql.Decimal(10, 2), line.quantity)
    .input('unitPrice', sql.Decimal(12, 2), line.unitPrice)
    .input('totalPrice', sql.Decimal(12, 2), totalPrice)
    .input('sortOrder', sql.Int, sortOrder)
    .query(`
      INSERT INTO fc_customer_bill_lines
        (bill_id, source_kind, claim_id, charge_id, description,
         quantity, unit_price, total_price, sort_order, created_at)
      VALUES
        (@billId, @sourceKind, @claimId, @chargeId, @description,
         @quantity, @unitPrice, @totalPrice, @sortOrder, SYSDATETIME())
    `);
}

/**
 * Recompute and persist a bill's money fields from its current lines:
 * subtotal = sum of line totals, tax = 9% GST, total = subtotal + tax.
 *
 * @param billId target bill.
 * @param executor optional transaction request source; defaults to the write
 *   pool. Pass a transaction-backed executor to participate in an atomic unit.
 */
export async function recomputeBillTotals(
  billId: number,
  executor?: ChargeExecutor,
): Promise<void> {
  const exec: ChargeExecutor = executor ?? (await getPool());
  const lines = await loadLines(exec, billId);
  const subtotal = sumLineTotals(lines.map((l) => ({ totalPrice: l.totalPrice })));
  const tax = computeGst(subtotal);
  const total = round2(subtotal + tax);

  await exec
    .request()
    .input('id', sql.Int, billId)
    .input('subtotal', sql.Decimal(12, 2), subtotal)
    .input('tax', sql.Decimal(12, 2), tax)
    .input('total', sql.Decimal(12, 2), total)
    .query(`
      UPDATE fc_customer_bills
      SET subtotal = @subtotal, tax_amount = @tax, total_amount = @total,
          updated_at = SYSDATETIME()
      WHERE id = @id
    `);
}

/**
 * Create a DRAFT bill with its lines in one transaction and return the new id.
 *
 * Mints `bill_ref` (`BILL-YYYYMMDD-NNNN`), inserts the header, inserts each line
 * (total_price = round(quantity*unitPrice, 2)), then sets header money from the
 * shared helpers (subtotal = sumLineTotals, tax = 9% GST, total = subtotal+tax).
 * Retries once on a `bill_ref` unique violation.
 */
export async function createBill(input: CreateBillInput, userId: number): Promise<number> {
  const pool = await getPool();

  async function tryInsert(): Promise<number> {
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const executor: ChargeExecutor = { request: () => new sql.Request(tx) };
      const prepared = await prepareLines(executor, input.customerCode, input.lines);
      const subtotal = sumLineTotals(prepared.map((p) => ({ totalPrice: p.totalPrice })));
      const { subtotal: roundedSubtotal, tax, total } = computeTotals(subtotal);
      const billRef = await generateBillRef(executor);

      const inserted = await executor
        .request()
        .input('billRef', sql.NVarChar(50), billRef)
        .input('customerCode', sql.NVarChar(50), input.customerCode)
        .input('customerName', sql.NVarChar(255), input.customerName)
        .input('subtotal', sql.Decimal(12, 2), roundedSubtotal)
        .input('tax', sql.Decimal(12, 2), tax)
        .input('total', sql.Decimal(12, 2), total)
        .input('notes', sql.NVarChar(sql.MAX), input.notes ?? null)
        .input('createdBy', sql.Int, userId)
        .query(`
          INSERT INTO fc_customer_bills
            (bill_ref, customer_code, customer_name, status,
             subtotal, tax_amount, total_amount, notes,
             created_by_user_id, created_at, updated_at)
          OUTPUT INSERTED.id
          VALUES
            (@billRef, @customerCode, @customerName, 'DRAFT',
             @subtotal, @tax, @total, @notes,
             @createdBy, SYSDATETIME(), SYSDATETIME())
        `);
      const billId: number = Number(inserted.recordset[0].id);

      for (const [index, { line, totalPrice }] of prepared.entries()) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- all inserts share one mssql transaction connection, which serializes requests; parallel awaits on a single tx error out
        await insertLine(executor, billId, line, totalPrice, index);
      }

      await tx.commit();
      return billId;
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
  }

  try {
    return await tryInsert();
  } catch (err) {
    if (isUniqueViolation(err)) {
      return await tryInsert();
    }
    throw err;
  }
}

/**
 * Append CLAIM lines to a DRAFT bill from a set of APPROVED claims, then
 * recompute totals — all in one transaction.
 *
 * Each claim becomes a line: description = "{category} claim {claimRef}",
 * unit_price = claim.amount, quantity = 1. Only DRAFT bills accept new lines;
 * each claim must exist, be APPROVED, and not already be attached to a line of
 * an active (non-REJECTED/CANCELLED) bill — attaching does not change the
 * claim's status (it flips to BILLED only at `markBillBilled`), so the
 * bill-line existence check is what prevents double-billing. Duplicate ids in
 * `claimIds` are collapsed before processing.
 */
export async function addLinesFromClaims(
  billId: number,
  claimIds: string[],
  userId: number,
): Promise<void> {
  void userId; // accepted for symmetry / future audit scoping
  const uniqueClaimIds = [...new Set(claimIds)];
  if (uniqueClaimIds.length === 0) return;

  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const executor: ChargeExecutor = { request: () => new sql.Request(tx) };

    const result = await executor.request().input('id', sql.Int, billId)
      .query(`SELECT status, customer_code FROM fc_customer_bills WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`);
    const header = result.recordset[0];
    if (!header) throw new Error('Bill not found');
    if (header.status !== 'DRAFT') throw new Error('Lines can only be added to a DRAFT bill');
    const existing = await loadLines(executor, billId);
    const prepared = await prepareLines(executor, header.customer_code, uniqueClaimIds.map(claimId => ({
      sourceKind: 'CLAIM', claimId, description: '', quantity: 1, unitPrice: 0,
    })));
    await prepared.reduce((previous, item, index) => previous.then(() =>
      insertLine(executor, billId, item.line, item.totalPrice, existing.length + index),
    ), Promise.resolve());

    await recomputeBillTotals(billId, executor);
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

/** Submission is projected in the workflow's transaction. A failed start
 * leaves the bill DRAFT, and retry also repairs legacy SUBMITTED orphans. */
export async function submitBill(billId: number, userId: number): Promise<void> {
  const pool = await getPool();
  const result = await pool.request().input('id', sql.Int, billId)
    .query(`SELECT status FROM fc_customer_bills WHERE id = @id`);
  if (!result.recordset[0] || !['DRAFT', 'SUBMITTED'].includes(result.recordset[0].status)) {
    throw new Error('Bill cannot be submitted (not found or not in DRAFT/SUBMITTED state)');
  }
  const started = await startInstance({ objectType: BILL_OBJECT_TYPE, objectId: String(billId), initiatedBy: userId });
  if (!started.success) throw new Error(started.error ?? 'Failed to start CUSTOMER_BILL workflow');
}

/** Called only by onStart using the engine transaction. The UPDATE acquires
 * the same bill header lock held by draft edits until their transaction ends. */
export async function onBillSubmitted(billId: number, request: sql.Request): Promise<void> {
  const result = await request.input('id', sql.Int, billId).query(`
    UPDATE fc_customer_bills
    SET status = 'SUBMITTED', submitted_at = COALESCE(submitted_at, SYSDATETIME()), updated_at = SYSDATETIME()
    WHERE id = @id AND status IN ('DRAFT', 'SUBMITTED')
  `);
  if (result.rowsAffected[0] !== 1) throw new Error('Bill cannot be submitted (not in DRAFT/SUBMITTED state)');
}

/**
 * Bill-approved projection hook: SUBMITTED → APPROVED, stamp approver + time.
 * Guarded — only transitions from SUBMITTED. Called by the workflow projector.
 */
export async function onBillApproved(
  billId: number,
  approverUserId: number,
  request: sql.Request,
): Promise<void> {
  const result = await request
    .input('id', sql.Int, billId)
    .input('approver', sql.Int, approverUserId)
    .query(`
      UPDATE fc_customer_bills
      SET status = 'APPROVED', approved_by_user_id = @approver,
          approved_at = SYSDATETIME(), rejection_reason = NULL,
          updated_at = SYSDATETIME()
      WHERE id = @id AND status = 'SUBMITTED'
    `);

  if (result.rowsAffected[0] === 0) {
    throw new Error('Bill cannot be approved (not found or not in SUBMITTED state)');
  }
}

/**
 * Bill-rejected projection hook: SUBMITTED → REJECTED, stamp approver + reason.
 * Guarded — only transitions from SUBMITTED. Called by the workflow projector.
 */
export async function onBillRejected(
  billId: number,
  approverUserId: number,
  reason: string,
  request: sql.Request,
): Promise<void> {
  const result = await request
    .input('id', sql.Int, billId)
    .input('approver', sql.Int, approverUserId)
    .input('reason', sql.NVarChar(500), reason)
    .query(`
      UPDATE fc_customer_bills
      SET status = 'REJECTED', rejection_reason = @reason,
          approved_by_user_id = @approver, updated_at = SYSDATETIME()
      WHERE id = @id AND status = 'SUBMITTED'
    `);

  if (result.rowsAffected[0] === 0) {
    throw new Error('Bill cannot be rejected (not found or not in SUBMITTED state)');
  }
}

/**
 * Mark an APPROVED bill as BILLED: APPROVED → BILLED, stamp billed_at, and
 * materialise each line into a `fc_customer_charges` row — all in one
 * transaction so the status flip and charge creation commit atomically.
 *
 * Per line:
 *   - CLAIM → promote the originating claim to a charge (links the claim's
 *     fc_customer_charges row).
 *   - CHARGE → already backed by a charge; nothing to insert.
 *   - ADHOC → insert a fresh charge (sourceType 'JOB' fallback, category 'BILL',
 *     amount = line total_price) carrying the bill's customer details.
 *
 * The header flip + ADHOC charge inserts commit atomically in one transaction.
 * CLAIM lines are promoted via `promoteClaimToCharge`, which owns its own
 * transaction; those run after the bill commits so we never nest a second
 * transaction on the same pooled connection. `promoteClaimToCharge` is
 * idempotent, so a re-run safely links the existing charge.
 *
 * The post-commit promotion loop is partial-failure tolerant: the bill is
 * already BILLED, so a per-claim failure must not throw out of the loop (that
 * would leave the bill BILLED with no recovery path — re-running /billed throws
 * 'not APPROVED'). Each promotion is isolated in its own try/catch; failures are
 * collected and returned so the caller can surface them. Because
 * `promoteClaimToCharge` is idempotent, a manual /promote retry per failed
 * claim still works.
 *
 * @returns `{ promoted, failed }` — claim ids that promoted vs. those that threw.
 */
export async function markBillBilled(
  billId: number,
  userId: number,
): Promise<{ promoted: string[]; failed: string[] }> {
  const pool = await getPool();
  const claimIdsToPromote: string[] = [];

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const executor: ChargeExecutor = { request: () => new sql.Request(tx) };

    const headerResult = await executor
      .request()
      .input('id', sql.Int, billId)
      .query(`
        SELECT status, customer_code, customer_name
        FROM fc_customer_bills WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @id
      `);
    const header = headerResult.recordset[0];
    if (!header) throw new Error('Bill not found');
    if (header.status !== 'APPROVED') {
      throw new Error('Bill cannot be billed (not in APPROVED state)');
    }

    const updated = await executor
      .request()
      .input('id', sql.Int, billId)
      .query(`
        UPDATE fc_customer_bills
        SET status = 'BILLED', billed_at = SYSDATETIME(), updated_at = SYSDATETIME()
        WHERE id = @id AND status = 'APPROVED'
      `);
    if (updated.rowsAffected[0] === 0) {
      throw new Error('Bill state changed during billing');
    }

    const lines = await loadLines(executor, billId);
    for (const line of lines) {
      if (line.sourceKind === 'CLAIM') {
        if (!line.claimId) {
          throw new Error(`CLAIM line ${line.id} is missing a claim id`);
        }
        // Defer claim promotion until after this transaction commits — it owns
        // its own transaction and cannot nest on the same connection.
        claimIdsToPromote.push(line.claimId);
      } else if (line.sourceKind === 'CHARGE') {
        // Already a charge — nothing to materialise.
        continue;
      } else {
        // ADHOC → mint a charge inside this transaction.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- runs on the shared transaction connection (serialized); see insertLine note above
        await insertCharge(
          {
            sourceType: 'JOB',
            customerCode: header.customer_code,
            customerName: header.customer_name,
            category: 'BILL',
            amount: line.totalPrice,
            description: line.description ?? undefined,
          },
          userId,
          executor,
        );
      }
    }

    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }

  // Promote claim-backed lines after the bill commit. Idempotent per claim.
  // The bill is already BILLED; never throw out of this loop — isolate each
  // promotion so one failure leaves the bill BILLED and the rest promoted, and
  // collect the failed claim ids for the caller to surface (a manual /promote
  // retry per failed claim still works because promoteClaimToCharge is idempotent).
  const promoted: string[] = [];
  const failed: string[] = [];
  for (const claimId of claimIdsToPromote) {
    try {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- deliberately sequential: each promotion is its own idempotent transaction with per-claim failure isolation (see comment above)
      await promoteClaimToCharge(claimId, userId);
      promoted.push(claimId);
    } catch (error) {
      console.error('Failed to promote claim to charge after billing', billId, claimId, error);
      failed.push(claimId);
    }
  }

  return { promoted, failed };
}

/**
 * Mark a BILLED bill as PAID: BILLED → PAID, stamp paid_at. Guarded — only
 * transitions from BILLED.
 */
export async function markBillPaid(billId: number, userId: number): Promise<void> {
  void userId; // accepted for symmetry / future audit scoping
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, billId)
    .query(`
      UPDATE fc_customer_bills
      SET status = 'PAID', paid_at = SYSDATETIME(), updated_at = SYSDATETIME()
      WHERE id = @id AND status = 'BILLED'
    `);

  if (result.rowsAffected[0] === 0) {
    throw new Error('Bill cannot be marked paid (not found or not in BILLED state)');
  }
}
