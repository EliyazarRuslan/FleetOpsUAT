// fc_limousine_mx_invoices / fc_limousine_account_mx_customers — every SQL
// statement of the Limousine → Maximo invoice. All values are bound parameters.
import { sql } from '@/lib/db';
import { MX_SETTLE_SECONDS, type InvoiceJobKind, type InvoiceStatus, type InvoiceSummary, type MxInvoiceRequest, type MxInvoiceResult } from '@/lib/limoInvoice/types';

type Executor = { request: () => sql.Request };

const TABLE = 'dbo.fc_limousine_mx_invoices';
const ERROR_MAX = 1000;

export type InvoiceGatewayMode = 'mock' | 'live';

export interface InvoiceRow {
  id: string | number;
  job_kind: InvoiceJobKind;
  job_id: string;
  job_code: string;
  external_ref: string;
  mx_customer: string;
  expected_pretax: number;
  status: InvoiceStatus;
  attempts: number;
  last_error: string | null;
  mx_sales_order: string | null;
  mx_invoice: string | null;
  mx_invoice_status: string | null;
  mx_pretax: number | null;
  mx_gst: number | null;
  mx_total: number | null;
  amount_matches: boolean | null;
  requested_at: Date;
  sent_at: Date | null;
  /** The mode the row was queued in (and is sent in). */
  gateway_mode: InvoiceGatewayMode | null;
  /** Worked out by the query, on the database clock — see RETRY_WAIT_COLUMNS. */
  retry_in_seconds?: number | null;
  send_now_in_seconds?: number | null;
}

/** A queued invoice that failed a try and waits for the next one (not one out with a sender). */
const WAITING_ON_RETRY = `status = 'QUEUED' AND last_error_code IS NOT NULL AND next_attempt_at > SYSDATETIME()
  AND (locked_until IS NULL OR locked_until <= SYSDATETIME())`;

/** The last try (updated_at, written when it failed) has had MX_SETTLE_SECONDS
 *  to finish in Maximo. One rule, read by the screens and enforced by sendQueuedNow. */
const SETTLED = `updated_at <= DATEADD(SECOND, -${MX_SETTLE_SECONDS}, SYSDATETIME())`;
const SETTLE_LEFT = `${MX_SETTLE_SECONDS} - DATEDIFF(SECOND, updated_at, SYSDATETIME())`;

/** How long until the next automatic try, and until "Send now" is allowed (0 =
 *  now, never 0 before SETTLED). Counted here so the screens never compare clocks. */
const RETRY_WAIT_COLUMNS = `CASE WHEN ${WAITING_ON_RETRY} THEN DATEDIFF(SECOND, SYSDATETIME(), next_attempt_at) END AS retry_in_seconds,
  CASE WHEN ${WAITING_ON_RETRY} THEN IIF(${SETTLED}, 0, IIF(${SETTLE_LEFT} < 1, 1, ${SETTLE_LEFT})) END AS send_now_in_seconds`;

const SUMMARY_COLUMNS = `id, job_kind, CAST(job_id AS VARCHAR(36)) AS job_id, job_code, external_ref, mx_customer, expected_pretax,
  status, attempts, last_error, mx_sales_order, mx_invoice, mx_invoice_status, mx_pretax, mx_gst, mx_total, amount_matches,
  requested_at, sent_at, gateway_mode, ${RETRY_WAIT_COLUMNS}`;

const money = (value: number | null): string | null => (value === null || value === undefined ? null : Number(value).toFixed(2));

export function toInvoiceSummary(row: InvoiceRow): InvoiceSummary {
  return {
    kind: row.job_kind,
    jobId: row.job_id.toLowerCase(),
    jobCode: row.job_code,
    status: row.status,
    mxCustomer: row.mx_customer,
    expectedPreTax: Number(row.expected_pretax).toFixed(2),
    invoiceNo: row.mx_invoice,
    salesOrder: row.mx_sales_order,
    invoiceStatus: row.mx_invoice_status,
    preTax: money(row.mx_pretax),
    gst: money(row.mx_gst),
    total: money(row.mx_total),
    amountMatches: row.amount_matches === null || row.amount_matches === undefined ? null : Boolean(row.amount_matches),
    attempts: row.attempts,
    lastError: row.last_error,
    requestedAt: new Date(row.requested_at).toISOString(),
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
    test: row.gateway_mode === 'mock',
    retryInSeconds: row.retry_in_seconds ?? null,
    sendNowInSeconds: row.send_now_in_seconds ?? null,
  };
}

export async function findInvoice(executor: Executor, kind: InvoiceJobKind, jobId: string): Promise<InvoiceRow | null> {
  const r = await executor.request()
    .input('kind', sql.VarChar(10), kind)
    .input('job_id', sql.UniqueIdentifier, jobId)
    .query<InvoiceRow>(`SELECT ${SUMMARY_COLUMNS} FROM ${TABLE} WHERE job_kind = @kind AND job_id = @job_id`);
  return r.recordset[0] ?? null;
}

/** The most recent invoices (the job lists read their badge from this). */
export async function listInvoices(executor: Executor, limit = 5000): Promise<InvoiceRow[]> {
  const r = await executor.request()
    .input('limit', sql.Int, limit)
    .query<InvoiceRow>(`SELECT TOP (@limit) ${SUMMARY_COLUMNS} FROM ${TABLE} ORDER BY requested_at DESC, id DESC`);
  return r.recordset;
}

export interface QueuedInvoice {
  kind: InvoiceJobKind;
  jobId: string;
  jobCode: string;
  accountId: string | null;
  request: MxInvoiceRequest;
  expectedPreTax: number;
  requestedBy: number;
  /** The mode it is queued in — only a sender in the same mode takes it. */
  mode: InvoiceGatewayMode;
}

function bindSnapshot(req: sql.Request, q: QueuedInvoice): sql.Request {
  return req
    .input('kind', sql.VarChar(10), q.kind)
    .input('job_id', sql.UniqueIdentifier, q.jobId)
    .input('mx_customer', sql.NVarChar(30), q.request.customer)
    .input('request_json', sql.NVarChar(sql.MAX), JSON.stringify(q.request))
    .input('expected_pretax', sql.Decimal(12, 2), q.expectedPreTax)
    .input('requested_by', sql.Int, q.requestedBy)
    .input('external_ref', sql.VarChar(10), q.request.externalRef)
    .input('mode', sql.VarChar(4), q.mode);
}

/* Queue clock: next_attempt_at and locked_until are DATETIME2 and are written
 * and compared with SYSDATETIME() only. GETDATE() is DATETIME (1/300 s): stored
 * in DATETIME2 it rounds up for one tick in three, and `column <= GETDATE()` is
 * then false within that tick — a row queued and claimed back to back was not due. */

/** Queue a job's invoice; false when the job already has one (one invoice per job). */
export async function insertQueued(executor: Executor, q: QueuedInvoice): Promise<boolean> {
  const r = await bindSnapshot(executor.request(), q)
    .input('job_code', sql.NVarChar(20), q.jobCode)
    .input('account_id', sql.NVarChar(50), q.accountId)
    .query(`
      INSERT INTO ${TABLE} (job_kind, job_id, job_code, external_ref, account_id, mx_customer, request_json, expected_pretax, requested_by, gateway_mode, next_attempt_at)
      SELECT @kind, @job_id, @job_code, @external_ref, @account_id, @mx_customer, @request_json, @expected_pretax, @requested_by, @mode, SYSDATETIME()
      WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} WITH (UPDLOCK, HOLDLOCK) WHERE job_kind = @kind AND job_id = @job_id)
    `);
  return (r.rowsAffected[0] ?? 0) > 0;
}

/** Put an invoice back in the queue with the job's charges as they are now: a
 *  FAILED one, or (replaceMock) a test row made in mock mode, whatever its state.
 *  The Maximo reference must be unchanged — a retry never switches reference. */
export async function requeueInvoice(executor: Executor, q: QueuedInvoice, replaceMock = false): Promise<boolean> {
  const r = await bindSnapshot(executor.request(), q)
    .input('replace_mock', sql.Bit, replaceMock)
    .query(`
      UPDATE ${TABLE}
      SET status = 'QUEUED', gateway_mode = @mode, attempts = 0, next_attempt_at = SYSDATETIME(), locked_until = NULL,
          last_error_code = NULL, last_error = NULL,
          mx_sales_order = NULL, mx_agreement = NULL, mx_invoice = NULL, mx_invoice_status = NULL,
          mx_pretax = NULL, mx_gst = NULL, mx_total = NULL, amount_matches = NULL, sent_at = NULL,
          mx_customer = @mx_customer, request_json = @request_json, expected_pretax = @expected_pretax,
          requested_by = @requested_by, requested_at = GETDATE(), updated_at = GETDATE()
      WHERE job_kind = @kind AND job_id = @job_id AND external_ref = @external_ref
        AND (status = 'FAILED' OR (@replace_mock = 1 AND gateway_mode = 'mock'))
    `);
  return (r.rowsAffected[0] ?? 0) > 0;
}

/** "Send now": make an invoice that waits on a retry due at once, for the sender's
 *  next tick. Only one queued in this server's mode, not out with a sender, and
 *  whose last try has had MX_SETTLE_SECONDS to finish in Maximo. The tries made
 *  and the saved request are untouched. False when nothing matched. */
export async function sendQueuedNow(executor: Executor, kind: InvoiceJobKind, jobId: string, mode: InvoiceGatewayMode): Promise<boolean> {
  const r = await executor.request()
    .input('kind', sql.VarChar(10), kind)
    .input('job_id', sql.UniqueIdentifier, jobId)
    .input('mode', sql.VarChar(4), mode)
    .input('settle', sql.Int, MX_SETTLE_SECONDS)
    .query(`
      UPDATE ${TABLE}
      SET next_attempt_at = SYSDATETIME()
      WHERE job_kind = @kind AND job_id = @job_id AND status = 'QUEUED' AND gateway_mode = @mode AND last_error_code IS NOT NULL
        AND next_attempt_at > SYSDATETIME() AND (locked_until IS NULL OR locked_until <= SYSDATETIME())
        AND updated_at <= DATEADD(SECOND, -@settle, SYSDATETIME())
    `);
  return (r.rowsAffected[0] ?? 0) > 0;
}

export interface ClaimedInvoice { id: string | number; external_ref: string; request_json: string; attempts: number }

/** Take the next due invoice of this mode — but only while NO invoice is out
 *  with any sender: Maximo's invoice numbering has no lock, so sends are serial
 *  across every process on this database, not just inside one. The table lock
 *  (on each reference, so the check reads committed rows) makes check + claim
 *  one step; the table is small and the statement takes milliseconds. A lease
 *  left by a crashed sender holds the queue only until it expires. */
export async function claimNext(executor: Executor, leaseSeconds: number, mode: InvoiceGatewayMode): Promise<ClaimedInvoice | null> {
  const r = await executor.request()
    .input('lease', sql.Int, leaseSeconds)
    .input('mode', sql.VarChar(4), mode)
    .query<ClaimedInvoice>(`
      UPDATE t
      SET locked_until = DATEADD(SECOND, @lease, SYSDATETIME()), attempts = t.attempts + 1, updated_at = GETDATE()
      OUTPUT inserted.id, inserted.external_ref, inserted.request_json, inserted.attempts
      FROM ${TABLE} AS t WITH (TABLOCKX)
      WHERE t.id = (
          SELECT TOP (1) due.id FROM ${TABLE} AS due WITH (TABLOCKX)
          WHERE due.status = 'QUEUED' AND due.gateway_mode = @mode AND due.next_attempt_at <= SYSDATETIME()
          ORDER BY due.next_attempt_at, due.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM ${TABLE} AS busy WITH (TABLOCKX)
          WHERE busy.status = 'QUEUED' AND busy.locked_until > SYSDATETIME()
        )
    `);
  return r.recordset[0] ?? null;
}

/** Store what Maximo returned. False when the row was no longer QUEUED (deleted
 *  or changed meanwhile) — the caller must not lose the numbers silently.
 *  amount_matches needs both Maximo's own check and ours against what we sent. */
export async function markSent(executor: Executor, id: string | number, result: MxInvoiceResult, mode: InvoiceGatewayMode): Promise<boolean> {
  const r = await executor.request()
    .input('id', sql.BigInt, id)
    .input('mode', sql.VarChar(4), mode)
    .input('sales_order', sql.NVarChar(30), result.salesOrder)
    .input('agreement', sql.NVarChar(30), result.agreement)
    .input('invoice', sql.NVarChar(30), result.invoice)
    .input('invoice_status', sql.NVarChar(30), result.invoiceStatus)
    .input('pretax', sql.Decimal(12, 2), result.preTax)
    .input('gst', sql.Decimal(12, 2), result.gst)
    .input('total', sql.Decimal(12, 2), result.total)
    .input('matches', sql.Bit, result.amountMatches)
    .query(`
      UPDATE ${TABLE}
      SET status = 'SENT', gateway_mode = @mode, locked_until = NULL, last_error_code = NULL, last_error = NULL,
          mx_sales_order = @sales_order, mx_agreement = @agreement, mx_invoice = @invoice, mx_invoice_status = @invoice_status,
          mx_pretax = @pretax, mx_gst = @gst, mx_total = @total,
          amount_matches = CASE WHEN @matches = 1 AND ABS(expected_pretax - @pretax) < 0.005 THEN 1 ELSE 0 END,
          sent_at = GETDATE(), updated_at = GETDATE()
      WHERE id = @id AND status = 'QUEUED'
    `);
  return (r.rowsAffected[0] ?? 0) > 0;
}

function bindError(req: sql.Request, id: string | number, code: string, message: string): sql.Request {
  return req
    .input('id', sql.BigInt, id)
    .input('code', sql.VarChar(60), code.slice(0, 60))
    .input('error', sql.NVarChar(ERROR_MAX), message.slice(0, ERROR_MAX));
}

/** Leave it queued for another try after `delaySeconds`. */
export async function markRetry(executor: Executor, id: string | number, code: string, message: string, delaySeconds: number): Promise<void> {
  await bindError(executor.request(), id, code, message)
    .input('delay', sql.Int, delaySeconds)
    .query(`
      UPDATE ${TABLE}
      SET next_attempt_at = DATEADD(SECOND, @delay, SYSDATETIME()), locked_until = NULL,
          last_error_code = @code, last_error = @error, updated_at = GETDATE()
      WHERE id = @id AND status = 'QUEUED'
    `);
}

export async function markFailed(executor: Executor, id: string | number, code: string, message: string): Promise<void> {
  await bindError(executor.request(), id, code, message).query(`
    UPDATE ${TABLE}
    SET status = 'FAILED', locked_until = NULL, last_error_code = @code, last_error = @error, updated_at = GETDATE()
    WHERE id = @id AND status = 'QUEUED'
  `);
}

// ----------------------------- account → Maximo customer -----------------------------

/** The name FleetOps holds for a Maximo customer number, for the confirm step;
 *  null when it is not in the FleetOps customer list. */
export async function findMxCustomerName(executor: Executor, mxCustomer: string | null): Promise<string | null> {
  if (!mxCustomer) return null;
  const r = await executor.request()
    .input('code', sql.NVarChar(30), mxCustomer)
    .query<{ customer_name: string | null }>('SELECT TOP (1) customer_name FROM dbo.fc_customers WHERE customer_code = @code');
  return r.recordset[0]?.customer_name?.trim() || null;
}

/** account id (lower case) → Maximo customer number, for every account that has one. */
export async function listAccountMxCustomers(executor: Executor): Promise<Map<string, string>> {
  const r = await executor.request()
    .query<{ account_id: string; mx_customer: string }>('SELECT CAST(account_id AS VARCHAR(36)) AS account_id, mx_customer FROM dbo.fc_limousine_account_mx_customers');
  return new Map(r.recordset.map((row) => [row.account_id.toLowerCase(), row.mx_customer]));
}

/** The account's Maximo customer number; null when none (or the account id is not a GUID). */
export async function findAccountMxCustomer(executor: Executor, accountId: string | null): Promise<string | null> {
  if (!accountId) return null;
  const r = await executor.request()
    .input('account', sql.NVarChar(50), accountId)
    .query<{ mx_customer: string }>('SELECT mx_customer FROM dbo.fc_limousine_account_mx_customers WHERE account_id = TRY_CONVERT(UNIQUEIDENTIFIER, @account)');
  return r.recordset[0]?.mx_customer ?? null;
}

/** Save (or, with null, clear) the account's Maximo customer number. */
export async function saveAccountMxCustomer(executor: Executor, accountId: string, mxCustomer: string | null, userId: number): Promise<void> {
  const req = executor.request().input('account_id', sql.UniqueIdentifier, accountId);
  if (mxCustomer === null) {
    await req.query('DELETE FROM dbo.fc_limousine_account_mx_customers WHERE account_id = @account_id');
    return;
  }
  await req
    .input('mx_customer', sql.NVarChar(30), mxCustomer)
    .input('updated_by', sql.Int, userId)
    .query(`
      MERGE dbo.fc_limousine_account_mx_customers WITH (HOLDLOCK) AS t
      USING (SELECT @account_id AS account_id) AS s ON t.account_id = s.account_id
      WHEN MATCHED THEN UPDATE SET mx_customer = @mx_customer, updated_by = @updated_by, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (account_id, mx_customer, updated_by) VALUES (@account_id, @mx_customer, @updated_by);
    `);
}
