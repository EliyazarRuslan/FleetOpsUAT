// "Create invoice" for a completed Limousine / Chauffeur job: the preview the
// screen shows before sending, and the request that queues it. Nothing here
// calls Maximo — the background sender (runSender.ts) does, one at a time.
import { getPool, getReadPool } from '@/lib/db';
import { buildInvoiceDraft, type DraftBlocker } from '@/lib/limoInvoice/draft';
import type { InvoiceJobKind, InvoiceSummary, MxFeeType } from '@/lib/limoInvoice/types';
import { limoInvoiceEndpoint, limoInvoiceMode, type LimoInvoiceMode } from './config';
import { loadInvoiceJob } from './jobFacts';
import { hasLimoInvoiceSchema, MISSING_LIMO_INVOICE_SCHEMA } from './schema';
import { findInvoice, findMxCustomerName, insertQueued, requeueInvoice, sendQueuedNow, toInvoiceSummary, type InvoiceRow } from './store';

export const INVOICING_OFF = 'Maximo invoicing is switched off on this server.';
export const INVOICING_NOT_CONFIGURED = 'The Maximo connection is not set up on this server — ask an administrator.';

/** Why invoices cannot be sent from this server right now; null when they can. */
export function invoicingUnavailable(mode: LimoInvoiceMode = limoInvoiceMode()): string | null {
  if (mode === 'off') return INVOICING_OFF;
  if (mode === 'live' && limoInvoiceEndpoint().endpoint === null) return INVOICING_NOT_CONFIGURED;
  return null;
}

export interface InvoicePreview {
  mode: LimoInvoiceMode;
  /** Why "Create invoice" is not available on this server; null when it is. */
  unavailable: string | null;
  jobCode: string | null;
  accountName: string;
  mxCustomer: string | null;
  /** The name FleetOps holds for that customer number; null when it does not know it. */
  mxCustomerName: string | null;
  feeType: MxFeeType | null;
  costCentre: string;
  description: string | null;
  lines: { description: string; amount: string }[];
  /** Pre-GST total, "123.45". */
  total: string;
  blockers: DraftBlocker[];
  invoice: InvoiceSummary | null;
  /** The job's charges no longer add up to what was sent. */
  chargesChanged: boolean;
}

const cents = (amount: number): number => Math.round(amount * 100);

/** What would be sent for this job, what blocks it, and the invoice it already has. */
export async function previewInvoice(kind: InvoiceJobKind, jobId: string, now: Date = new Date()): Promise<InvoicePreview | null> {
  const pool = await getReadPool();
  const ready = await hasLimoInvoiceSchema(pool);
  const mode = limoInvoiceMode();
  if (!ready) {
    return {
      mode, unavailable: MISSING_LIMO_INVOICE_SCHEMA, jobCode: null, accountName: '', mxCustomer: null, mxCustomerName: null, feeType: null, costCentre: '',
      description: null, lines: [], total: '0.00', blockers: [], invoice: null, chargesChanged: false,
    };
  }
  const job = await loadInvoiceJob(pool, kind, jobId, now);
  if (!job) return null;
  const draft = buildInvoiceDraft(job.facts);
  const row = await findInvoice(pool, kind, jobId);
  const invoice = row ? toInvoiceSummary(row) : null;
  // The name is a safeguard for the eye only — never a reason to fail the preview.
  const mxCustomerName = await findMxCustomerName(pool, job.facts.mxCustomer).catch(() => null);
  return {
    mode,
    unavailable: invoicingUnavailable(mode),
    jobCode: job.facts.jobCode,
    accountName: job.accountName,
    mxCustomer: job.facts.mxCustomer,
    mxCustomerName,
    feeType: draft.feeType,
    costCentre: draft.costCentre,
    description: draft.request?.description ?? null,
    lines: draft.lines.map((line) => ({ description: line.description, amount: line.amount.toFixed(2) })),
    total: (draft.totalCents / 100).toFixed(2),
    blockers: draft.blockers,
    invoice,
    chargesChanged: Boolean(row && row.status !== 'FAILED' && cents(Number(row.expected_pretax)) !== draft.totalCents),
  };
}

export type RequestInvoiceResult =
  | { ok: true; invoice: InvoiceSummary; queued: 'new' | 'retry' | 'already' }
  | { ok: false; status: 404 | 409 | 422 | 503; error: string };

const refuse = (status: 404 | 409 | 422 | 503, error: string): RequestInvoiceResult => ({ ok: false, status, error });

/** SQL Server 2601 / 2627 — a unique index refused the row. */
const isUniqueViolation = (error: unknown): boolean => [2601, 2627].includes(Number((error as { number?: unknown } | null)?.number));

/** A test row made in mock mode stands for nothing in Maximo: on a live server
 *  the real invoice replaces it. */
const isReplaceableTest = (row: InvoiceRow | null, mode: LimoInvoiceMode): boolean => mode === 'live' && row?.gateway_mode === 'mock';

/** Why the invoice the job already has stops a new request; null when it does not. */
function existingBlocks(existing: InvoiceRow | null, externalRef: string, mode: LimoInvoiceMode): RequestInvoiceResult | null {
  if (!existing) return null;
  // The reference is what Maximo dedupes on: a retry under another one could make a second invoice.
  if (existing.external_ref !== externalRef) {
    return refuse(409, `This job was sent to Maximo as ${existing.external_ref}, and its job code is now ${externalRef}. Check Maximo for ${existing.external_ref} before invoicing again.`);
  }
  if (isReplaceableTest(existing, mode)) return null;
  if (existing.status === 'SENT') return refuse(409, `This job is already invoiced${existing.mx_invoice ? ` — ${existing.mx_invoice}` : ''}.`);
  if (existing.status === 'QUEUED') return { ok: true, invoice: toInvoiceSummary(existing), queued: 'already' };
  return null;
}

/** Queue the job's invoice for the sender. Safe to repeat: a job has one invoice.
 *  `confirmedTotal` is the pre-GST total the user saw and confirmed ("123.45"):
 *  when the job's charges no longer add up to it, nothing is queued. */
export async function requestInvoice(kind: InvoiceJobKind, jobId: string, userId: number, confirmedTotal: string | null = null, now: Date = new Date()): Promise<RequestInvoiceResult> {
  const mode = limoInvoiceMode();
  const unavailable = invoicingUnavailable(mode);
  if (unavailable || mode === 'off') return refuse(503, unavailable ?? INVOICING_OFF);
  const pool = await getPool();
  if (!(await hasLimoInvoiceSchema(pool))) return refuse(503, MISSING_LIMO_INVOICE_SCHEMA);

  const job = await loadInvoiceJob(pool, kind, jobId, now);
  if (!job) return refuse(404, 'Job not found');

  const draft = buildInvoiceDraft(job.facts);
  const existing = await findInvoice(pool, kind, jobId);
  const blocked = existingBlocks(existing, draft.request?.externalRef ?? existing?.external_ref ?? '', mode);
  if (blocked) return blocked;
  if (!draft.request) return refuse(422, draft.blockers.map((b) => b.message).join(' ') || 'This job cannot be invoiced yet.');
  if (confirmedTotal !== null && cents(Number(confirmedTotal)) !== draft.totalCents) {
    return refuse(409, `The charges changed after you opened this invoice — the total is now S$${(draft.totalCents / 100).toFixed(2)} before GST. Check the lines and confirm again.`);
  }

  const snapshot = { kind, jobId, jobCode: draft.request.externalRef, accountId: job.accountId, request: draft.request, expectedPreTax: draft.totalCents / 100, requestedBy: userId, mode };
  let written: boolean;
  try {
    written = existing ? await requeueInvoice(pool, snapshot, isReplaceableTest(existing, mode)) : await insertQueued(pool, snapshot);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Two clicks at once land here too; the invoice read below tells them apart.
    written = false;
  }
  const saved = await findInvoice(pool, kind, jobId);
  if (!saved) return refuse(409, `Job code ${draft.request.externalRef} is already used by another job's invoice — a Maximo reference is used once.`);
  // Not written = another user got there first; report the invoice as it now stands.
  return { ok: true, invoice: toInvoiceSummary(saved), queued: written ? (existing ? 'retry' : 'new') : 'already' };
}

export type SendNowResult =
  | { ok: true; invoice: InvoiceSummary; /** False when it was already on its way. */ hurried: boolean }
  | { ok: false; status: 404 | 409 | 503; error: string };

const refuseNow = (status: 404 | 409 | 503, error: string): SendNowResult => ({ ok: false, status, error });

/** Why this invoice cannot be sent now; null when it can, or is already on its way. */
function sendNowBlocker(row: InvoiceRow, mode: 'mock' | 'live'): SendNowResult | null {
  if (row.status === 'SENT') return refuseNow(409, `This job is already invoiced${row.mx_invoice ? ` — ${row.mx_invoice}` : ''}.`);
  if (row.status === 'FAILED') return refuseNow(409, 'This invoice failed — open it and use Send again.');
  if (row.gateway_mode !== mode) {
    return refuseNow(409, mode === 'live'
      ? 'This invoice was queued in test mode, and this server sends to Maximo. Create the invoice again to replace it.'
      : 'This invoice was queued for Maximo, and this server is in test mode.');
  }
  if ((row.send_now_in_seconds ?? 0) > 0) return refuseNow(409, 'Maximo may still be working on the last try. Wait a few minutes, then send it now.');
  return null;
}

/** "Send now" on an invoice that waits for its next automatic try: the sender
 *  takes it on its next tick instead. It sends what was confirmed, unchanged,
 *  and never sooner than Maximo needs to finish the try before — the store's
 *  update holds that rule; the checks here only say why. */
export async function sendInvoiceNow(kind: InvoiceJobKind, jobId: string): Promise<SendNowResult> {
  const mode = limoInvoiceMode();
  const unavailable = invoicingUnavailable(mode);
  if (unavailable || mode === 'off') return refuseNow(503, unavailable ?? INVOICING_OFF);
  const pool = await getPool();
  if (!(await hasLimoInvoiceSchema(pool))) return refuseNow(503, MISSING_LIMO_INVOICE_SCHEMA);

  const row = await findInvoice(pool, kind, jobId);
  if (!row) return refuseNow(404, 'This job has no invoice.');
  const blocked = sendNowBlocker(row, mode);
  if (blocked) return blocked;
  // Queued and not waiting on a retry: due, or out with the sender — nothing to hurry.
  const waiting = row.retry_in_seconds !== null && row.retry_in_seconds !== undefined;
  const hurried = waiting ? await sendQueuedNow(pool, kind, jobId, mode) : false;
  return { ok: true, hurried, invoice: { ...toInvoiceSummary(row), retryInSeconds: null, sendNowInSeconds: null } };
}
