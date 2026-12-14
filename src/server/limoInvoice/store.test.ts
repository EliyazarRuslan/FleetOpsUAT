import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
interface Call { sql: string; inputs: Record<string, unknown> }

const m = vi.hoisted(() => ({
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  rows: [] as Record<string, unknown>[],
  affected: 1,
}));

vi.mock('@/lib/db', () => ({
  sql: {
    NVarChar: (n: unknown) => `NVarChar(${n})`, VarChar: (n: unknown) => `VarChar(${n})`, Decimal: () => 'Decimal',
    Int: 'Int', BigInt: 'BigInt', Bit: 'Bit', UniqueIdentifier: 'UniqueIdentifier', MAX: 'MAX',
  },
}));

import {
  claimNext, findAccountMxCustomer, findInvoice, findMxCustomerName, insertQueued, listAccountMxCustomers, markFailed, markRetry, markSent,
  requeueInvoice, saveAccountMxCustomer, sendQueuedNow, toInvoiceSummary, type InvoiceRow, type QueuedInvoice,
} from './store';
import { MX_SETTLE_SECONDS } from '@/lib/limoInvoice/types';

const executor = {
  request() {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _type: unknown, value: unknown) { inputs[name] = value; return r; },
      query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.rows, rowsAffected: [m.affected] }; },
    };
    return r;
  },
} as never;

const last = (): Call => m.calls[m.calls.length - 1];
const flat = (q: string) => q.replace(/\s+/g, ' ');

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';
const queued: QueuedInvoice = {
  kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', accountId: 'acc-1', expectedPreTax: 487.5, requestedBy: 12, mode: 'live',
  request: { externalRef: 'L7P0AAH', customer: "C0000'430", costCentre: '015', description: 'BEING CHARGES', lines: [{ type: 'MISC - TRANSFER SERVICE', description: 'Base fare', amount: 487.5 }] },
};

beforeEach(() => { m.calls = []; m.rows = []; m.affected = 1; });

describe('insertQueued', () => {
  it('inserts only when the job has no invoice, with every value bound', async () => {
    expect(await insertQueued(executor, queued)).toBe(true);
    const call = last();
    expect(flat(call.sql)).toContain('WHERE NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_mx_invoices WITH (UPDLOCK, HOLDLOCK) WHERE job_kind = @kind AND job_id = @job_id)');
    expect(call.inputs).toMatchObject({
      kind: 'LIMOUSINE', job_id: JOB_ID, job_code: 'L7P0AAH', external_ref: 'L7P0AAH', account_id: 'acc-1',
      mx_customer: "C0000'430", expected_pretax: 487.5, requested_by: 12, mode: 'live',
    });
    // The mode it was queued in travels with the row: only a sender in that mode takes it.
    expect(flat(call.sql)).toContain('requested_by, gateway_mode, next_attempt_at) SELECT');
    // Due the moment it is queued: same clock as the claim, not the column default.
    expect(flat(call.sql)).toContain('@requested_by, @mode, SYSDATETIME() WHERE NOT EXISTS');
    expect(JSON.parse(call.inputs.request_json as string)).toEqual(queued.request);
    // Values never reach the SQL text.
    expect(call.sql).not.toContain("C0000'430");
  });

  it('reports false when the job already has one', async () => {
    m.affected = 0;
    expect(await insertQueued(executor, queued)).toBe(false);
  });
});

describe('requeueInvoice', () => {
  it('resets only a FAILED invoice of the same reference and replaces what will be sent', async () => {
    expect(await requeueInvoice(executor, queued)).toBe(true);
    const q = flat(last().sql);
    expect(q).toContain("SET status = 'QUEUED', gateway_mode = @mode, attempts = 0");
    expect(q).toContain("WHERE job_kind = @kind AND job_id = @job_id AND external_ref = @external_ref AND (status = 'FAILED' OR (@replace_mock = 1 AND gateway_mode = 'mock'))");
    expect(q).toContain('request_json = @request_json');
    expect(q).toContain('next_attempt_at = SYSDATETIME(), locked_until = NULL');
    expect(last().inputs).toMatchObject({ replace_mock: false, external_ref: 'L7P0AAH', mode: 'live' });
  });

  it('clears what an earlier (test) send stored, so a replaced row shows nothing stale', async () => {
    await requeueInvoice(executor, queued, true);
    const q = flat(last().sql);
    expect(q).toContain('mx_invoice = NULL');
    expect(q).toContain('amount_matches = NULL, sent_at = NULL');
    expect(last().inputs.replace_mock).toBe(true);
  });

  it('reports false when nothing matched (not failed, or another reference)', async () => {
    m.affected = 0;
    expect(await requeueInvoice(executor, queued)).toBe(false);
  });
});

describe('claimNext', () => {
  it('leases the oldest due invoice of its mode and counts the attempt', async () => {
    m.rows = [{ id: '7', external_ref: 'L7P0AAH', request_json: '{}', attempts: 1 }];
    expect(await claimNext(executor, 210, 'live')).toEqual(m.rows[0]);
    const q = flat(last().sql);
    expect(q).toContain("due.status = 'QUEUED' AND due.gateway_mode = @mode AND due.next_attempt_at <= SYSDATETIME()");
    expect(q).toContain('ORDER BY due.next_attempt_at, due.id');
    expect(q).toContain('locked_until = DATEADD(SECOND, @lease, SYSDATETIME()), attempts = t.attempts + 1');
    expect(last().inputs).toEqual({ lease: 210, mode: 'live' });
  });

  it('claims nothing while any invoice is out with a sender — sends are serial across processes', async () => {
    await claimNext(executor, 210, 'mock');
    const q = flat(last().sql);
    expect(q).toContain("AND NOT EXISTS ( SELECT 1 FROM dbo.fc_limousine_mx_invoices AS busy WITH (TABLOCKX) WHERE busy.status = 'QUEUED' AND busy.locked_until > SYSDATETIME() )");
    // Every reference takes the table lock, so check + claim is one step.
    expect(q.match(/WITH \(TABLOCKX\)/g)).toHaveLength(3);
  });

  it('returns null when nothing is due', async () => {
    expect(await claimNext(executor, 210, 'live')).toBeNull();
  });
});

describe('outcome writers', () => {
  const SENT = { created: true, salesOrder: 'SO1', agreement: null, invoice: 'CXI00191502', invoiceStatus: 'REVIEWED', preTax: 487.5, gstPercent: 9, gst: 43.88, total: 531.38, amountMatches: true };

  it('markSent trusts the amount only when Maximo says so AND it equals what FleetOps sent', async () => {
    await markSent(executor, '7', SENT, 'live');
    expect(flat(last().sql)).toContain('amount_matches = CASE WHEN @matches = 1 AND ABS(expected_pretax - @pretax) < 0.005 THEN 1 ELSE 0 END');
  });

  it('markSent reports false when the row was no longer queued', async () => {
    m.affected = 0;
    expect(await markSent(executor, '7', SENT, 'live')).toBe(false);
  });

  it('markSent stores the Maximo numbers on a QUEUED row only', async () => {
    expect(await markSent(executor, '7', SENT, 'live')).toBe(true);
    const call = last();
    expect(flat(call.sql)).toContain("SET status = 'SENT'");
    expect(flat(call.sql)).toContain("WHERE id = @id AND status = 'QUEUED'");
    expect(call.inputs).toMatchObject({ id: '7', mode: 'live', sales_order: 'SO1', agreement: null, invoice: 'CXI00191502', pretax: 487.5, gst: 43.88, total: 531.38, matches: true });
  });

  it('markRetry releases the lease and schedules the next attempt', async () => {
    await markRetry(executor, '7', 'TIMEOUT', 'x'.repeat(1500), 300);
    const call = last();
    expect(flat(call.sql)).toContain('next_attempt_at = DATEADD(SECOND, @delay, SYSDATETIME()), locked_until = NULL');
    expect(call.inputs).toMatchObject({ code: 'TIMEOUT', delay: 300 });
    expect((call.inputs.error as string).length).toBe(1000);
  });

  it('markFailed parks the invoice for a person', async () => {
    await markFailed(executor, '7', 'CUSTOMER_NOT_FOUND', 'no such customer');
    expect(flat(last().sql)).toContain("SET status = 'FAILED', locked_until = NULL");
    expect(last().inputs).toMatchObject({ code: 'CUSTOMER_NOT_FOUND', error: 'no such customer' });
  });
});

describe('findInvoice / toInvoiceSummary', () => {
  const row: InvoiceRow = {
    id: '7', job_kind: 'LIMOUSINE', job_id: JOB_ID.toUpperCase(), job_code: 'L7P0AAH', external_ref: 'L7P0AAH', mx_customer: 'C00000430',
    expected_pretax: 487.5, status: 'SENT', attempts: 1, last_error: null, mx_sales_order: 'SO1', mx_invoice: 'CXI00191502',
    mx_invoice_status: 'REVIEWED', mx_pretax: 487.5, mx_gst: 43.88, mx_total: 531.38, amount_matches: true,
    requested_at: new Date('2026-12-14T03:00:00Z'), sent_at: new Date('2026-12-14T03:01:00Z'), gateway_mode: 'live',
  };

  it('marks a row made in mock mode as a test', () => {
    expect(toInvoiceSummary({ ...row, gateway_mode: 'mock' }).test).toBe(true);
    expect(toInvoiceSummary({ ...row, gateway_mode: null }).test).toBe(false);
  });

  it('reads one job by kind and id', async () => {
    m.rows = [row as unknown as Row];
    expect(await findInvoice(executor, 'LIMOUSINE', JOB_ID)).toBe(row);
    expect(last().inputs).toEqual({ kind: 'LIMOUSINE', job_id: JOB_ID });
  });

  it('maps a row to the wire shape: lower-case id, 2-decimal amounts, ISO times', () => {
    expect(toInvoiceSummary(row)).toEqual({
      kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', status: 'SENT', mxCustomer: 'C00000430', expectedPreTax: '487.50',
      invoiceNo: 'CXI00191502', salesOrder: 'SO1', invoiceStatus: 'REVIEWED', preTax: '487.50', gst: '43.88', total: '531.38',
      amountMatches: true, attempts: 1, lastError: null, requestedAt: '2026-12-14T03:00:00.000Z', sentAt: '2026-12-14T03:01:00.000Z', test: false,
      retryInSeconds: null, sendNowInSeconds: null,
    });
  });

  it('carries how long a queued invoice waits for its next try, and when it may be sent now', () => {
    const waiting = toInvoiceSummary({ ...row, status: 'QUEUED', retry_in_seconds: 1620, send_now_in_seconds: 0 });
    expect(waiting).toMatchObject({ retryInSeconds: 1620, sendNowInSeconds: 0 });
    expect(toInvoiceSummary({ ...row, retry_in_seconds: null, send_now_in_seconds: null })).toMatchObject({ retryInSeconds: null, sendNowInSeconds: null });
  });

  it('works the two waits out on the database clock, for a row waiting on a retry only', async () => {
    await findInvoice(executor, 'LIMOUSINE', JOB_ID);
    const q = flat(last().sql);
    const waiting = "status = 'QUEUED' AND last_error_code IS NOT NULL AND next_attempt_at > SYSDATETIME() AND (locked_until IS NULL OR locked_until <= SYSDATETIME())";
    expect(q).toContain(`CASE WHEN ${waiting} THEN DATEDIFF(SECOND, SYSDATETIME(), next_attempt_at) END AS retry_in_seconds`);
    // Settled is judged exactly as sendQueuedNow judges it, so the button is never offered a moment early.
    const settled = `updated_at <= DATEADD(SECOND, -${MX_SETTLE_SECONDS}, SYSDATETIME())`;
    const left = `${MX_SETTLE_SECONDS} - DATEDIFF(SECOND, updated_at, SYSDATETIME())`;
    expect(q).toContain(`CASE WHEN ${waiting} THEN IIF(${settled}, 0, IIF(${left} < 1, 1, ${left})) END AS send_now_in_seconds`);
  });

  it('keeps unknowns null for a queued row', () => {
    const summary = toInvoiceSummary({ ...row, status: 'QUEUED', mx_invoice: null, mx_pretax: null, mx_gst: null, mx_total: null, amount_matches: null, sent_at: null });
    expect(summary).toMatchObject({ invoiceNo: null, preTax: null, total: null, amountMatches: null, sentAt: null });
  });
});

describe('sendQueuedNow', () => {
  it('makes an invoice that waits on a retry due now, only once its last try has settled', async () => {
    expect(await sendQueuedNow(executor, 'LIMOUSINE', JOB_ID, 'live')).toBe(true);
    const q = flat(last().sql);
    expect(q).toContain('SET next_attempt_at = SYSDATETIME() WHERE');
    expect(q).toContain("WHERE job_kind = @kind AND job_id = @job_id AND status = 'QUEUED' AND gateway_mode = @mode AND last_error_code IS NOT NULL");
    expect(q).toContain('AND next_attempt_at > SYSDATETIME() AND (locked_until IS NULL OR locked_until <= SYSDATETIME())');
    // Maximo may still be working on the try that timed out: a repeat before it has finished could make a second invoice.
    expect(q).toContain('AND updated_at <= DATEADD(SECOND, -@settle, SYSDATETIME())');
    expect(last().inputs).toEqual({ kind: 'LIMOUSINE', job_id: JOB_ID, mode: 'live', settle: MX_SETTLE_SECONDS });
  });

  it('keeps the tries made so far and the time of the last one', async () => {
    await sendQueuedNow(executor, 'LIMOUSINE', JOB_ID, 'live');
    const set = flat(last().sql).split(' WHERE ')[0];
    expect(set).not.toContain('attempts');
    expect(set).not.toContain('updated_at');
    expect(set).not.toContain('last_error');
  });

  it('reports false when the invoice is not waiting on a retry', async () => {
    m.affected = 0;
    expect(await sendQueuedNow(executor, 'LIMOUSINE', JOB_ID, 'live')).toBe(false);
  });
});

describe('account Maximo customer', () => {
  it('lists every saved number by lower-case account id', async () => {
    m.rows = [{ account_id: 'ABCDEF00-0000-0000-0000-000000000001', mx_customer: 'C00000430' }];
    expect([...(await listAccountMxCustomers(executor))]).toEqual([['abcdef00-0000-0000-0000-000000000001', 'C00000430']]);
  });

  it('tolerates an account id that is not a GUID', async () => {
    expect(await findAccountMxCustomer(executor, 'legacy-code')).toBeNull();
    expect(flat(last().sql)).toContain('TRY_CONVERT(UNIQUEIDENTIFIER, @account)');
    expect(await findAccountMxCustomer(executor, null)).toBeNull();
  });

  it('saves with MERGE and clears with DELETE', async () => {
    await saveAccountMxCustomer(executor, JOB_ID, 'C00000430', 12);
    expect(flat(last().sql)).toContain('MERGE dbo.fc_limousine_account_mx_customers WITH (HOLDLOCK)');
    expect(last().inputs).toEqual({ account_id: JOB_ID, mx_customer: 'C00000430', updated_by: 12 });
    await saveAccountMxCustomer(executor, JOB_ID, null, 12);
    expect(flat(last().sql)).toBe('DELETE FROM dbo.fc_limousine_account_mx_customers WHERE account_id = @account_id');
  });
});

describe('findMxCustomerName', () => {
  it('reads the name FleetOps holds for the number, bound as a parameter', async () => {
    m.rows = [{ customer_name: ' Example Mobility Pte Ltd ' }];
    expect(await findMxCustomerName(executor, "C0000'430")).toBe('Example Mobility Pte Ltd');
    expect(last().inputs).toEqual({ code: "C0000'430" });
    expect(last().sql).not.toContain("C0000'430");
  });

  it('answers null without a query when there is no number, and null when it is unknown', async () => {
    expect(await findMxCustomerName(executor, null)).toBeNull();
    expect(m.calls).toHaveLength(0);
    expect(await findMxCustomerName(executor, 'C00000430')).toBeNull();
  });
});

describe('queue clock', () => {
  // GETDATE() is DATETIME (1/300 s). Stored in these DATETIME2 columns it rounds
  // up for one tick in three, and `column <= GETDATE()` is then false in the same
  // tick: a row queued and claimed back to back was not due. Seen on SQL Server.
  it('reads and writes the due time and the lease with one clock', async () => {
    await insertQueued(executor, queued);
    await requeueInvoice(executor, queued);
    await claimNext(executor, 180, 'live');
    await markRetry(executor, '7', 'TIMEOUT', 'x', 300);
    await sendQueuedNow(executor, 'LIMOUSINE', JOB_ID, 'live');
    await findInvoice(executor, 'LIMOUSINE', JOB_ID);
    for (const call of m.calls) {
      const clocked = flat(call.sql).match(/(next_attempt_at|locked_until)\s*(=|<=|>)\s*(DATEADD\(SECOND, @\w+, )?GETDATE\(\)/g);
      expect(clocked).toBeNull();
    }
  });
});
