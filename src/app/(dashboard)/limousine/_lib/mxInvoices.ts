/** Limousine / Chauffeur job → Maximo invoice, as the screens read it. */
import type { DraftBlocker } from '@/lib/limoInvoice/draft';
import type { InvoiceStage } from './jobList';
import type { InvoiceJobKind, InvoiceSummary } from '@/lib/limoInvoice/types';
import { formatSgd } from '@/lib/limousineCharges';
import { fetchEnvelope, jsonInit } from './limoFetch';

export const MX_INVOICES_QUERY_KEY = ['limousine-mx-invoices'] as const;
/** First part of every preview key — invalidate with it alone to refresh all previews. */
export const MX_INVOICE_PREVIEW_KEY = 'limousine-mx-invoice-preview';
export const mxInvoicePreviewKey = (kind: InvoiceJobKind, jobId: string) => [MX_INVOICE_PREVIEW_KEY, kind, jobId] as const;

export interface InvoiceListResponse { success: boolean; data: InvoiceSummary[]; unavailable: string | null }

/** GET /api/limousine/mx-invoices/preview — see the server's InvoicePreview. */
export interface InvoicePreviewData {
  mode: 'off' | 'mock' | 'live';
  unavailable: string | null;
  jobCode: string | null;
  accountName: string;
  mxCustomer: string | null;
  mxCustomerName: string | null;
  feeType: string | null;
  costCentre: string;
  description: string | null;
  lines: { description: string; amount: string }[];
  total: string;
  blockers: DraftBlocker[];
  invoice: InvoiceSummary | null;
  chargesChanged: boolean;
}
interface PreviewResponse { success: boolean; data: InvoicePreviewData }

export const invoiceKey = (kind: InvoiceJobKind, jobId: string): string => `${kind}:${jobId.toLowerCase()}`;

export function invoicesByJob(list: readonly InvoiceSummary[] | undefined): Map<string, InvoiceSummary> {
  return new Map((list ?? []).map((invoice) => [invoiceKey(invoice.kind, invoice.jobId), invoice]));
}

/** Maximo invoice statuses that read as billed. The invoice is created at
 *  REVIEWED; it reads Billed once the stored Maximo status (mx_invoice_status)
 *  is one of these — kept here so the list can grow with Maximo's workflow. */
export const MX_BILLED_INVOICE_STATUSES: readonly string[] = ['BILLED'];

/** The job's invoice stage as Maximo has it: Created once Maximo issued the
 *  invoice number, Billed once Maximo's status for it is billed. Sending, failed
 *  and test-mode invoices are not in Maximo, so they have no stage (null). */
export function invoiceStageOf(invoice: InvoiceSummary | undefined): InvoiceStage | null {
  if (!invoice || invoice.status !== 'SENT' || invoice.test) return null;
  const mxStatus = invoice.invoiceStatus?.trim().toUpperCase() ?? '';
  return MX_BILLED_INVOICE_STATUSES.includes(mxStatus) ? 'billed' : 'created';
}

/** Poll faster while an invoice is on its way to Maximo. */
export function invoiceRefetchMs(list: readonly InvoiceSummary[] | undefined): number {
  return (list ?? []).some((invoice) => invoice.status === 'QUEUED') ? 10_000 : 60_000;
}

export type InvoicePanelState = 'sent' | 'sending' | 'failed' | 'unavailable' | 'blocked' | 'ready';

/** The invoice that counts for the job. On a live server a test row made in
 *  mock mode does not: the real invoice replaces it. */
export function standingInvoice(preview: InvoicePreviewData): InvoiceSummary | null {
  return preview.invoice && !(preview.invoice.test && preview.mode === 'live') ? preview.invoice : null;
}

export function panelStateOf(preview: InvoicePreviewData): InvoicePanelState {
  const invoice = standingInvoice(preview);
  if (invoice?.status === 'SENT') return 'sent';
  if (invoice?.status === 'QUEUED') return 'sending';
  if (invoice?.status === 'FAILED') return 'failed';
  if (preview.unavailable) return 'unavailable';
  return preview.blockers.length ? 'blocked' : 'ready';
}

/** A wait in words — "less than a minute", "about 27 minutes". */
export function waitText(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (seconds < 60) return 'less than a minute';
  return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

export interface RetryWait {
  /** Until the next automatic try. */
  nextTry: string;
  canSendNow: boolean;
  /** Until "Send now" is allowed, while Maximo may still be working on the last try; null otherwise. */
  sendNowIn: string | null;
}

/** For a queued invoice waiting on a retry: when it goes by itself, and whether
 *  the user may send it now. Null when it is not waiting on one. */
export function retryWaitOf(preview: InvoicePreviewData, invoice: InvoiceSummary): RetryWait | null {
  if (invoice.status !== 'QUEUED' || invoice.retryInSeconds === null) return null;
  const settleLeft = invoice.sendNowInSeconds ?? 0;
  const sendable = !preview.unavailable && invoice.sendNowInSeconds !== null;
  // Worth a mention only when "Send now" would come before the automatic try.
  const sooner = settleLeft > 0 && settleLeft < invoice.retryInSeconds;
  return {
    nextTry: waitText(invoice.retryInSeconds),
    canSendNow: sendable && settleLeft === 0,
    sendNowIn: sendable && sooner ? waitText(settleLeft) : null,
  };
}

/** "487.50" → "S$487.50"; "-50.00" → "-S$50.00"; null → "—". */
export function formatMoney(amount: string | null): string {
  const cents = amount === null ? Number.NaN : Math.round(Number(amount) * 100);
  return Number.isFinite(cents) ? formatSgd(cents) : '—';
}

const SG_DATE_TIME = new Intl.DateTimeFormat('en-SG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Singapore' });

/** An ISO time on the Singapore clock — "14 Dec 2026, 11:01 am". */
export function formatSentAt(iso: string | null): string {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime()) ? SG_DATE_TIME.format(at) : '—';
}

export async function fetchMxInvoices(): Promise<InvoiceListResponse> {
  return fetchEnvelope<InvoiceListResponse>('/api/limousine/mx-invoices', 'Unable to load invoices');
}

export async function fetchInvoicePreview(kind: InvoiceJobKind, jobId: string): Promise<InvoicePreviewData> {
  const query = new URLSearchParams({ kind, jobId });
  const body = await fetchEnvelope<PreviewResponse>(`/api/limousine/mx-invoices/preview?${query}`, 'Unable to load the invoice');
  return body.data;
}

/** `total` is the pre-GST total on screen when the user confirmed; the server
 *  refuses if the job's charges no longer add up to it. */
export async function createMxInvoice(kind: InvoiceJobKind, jobId: string, total: string): Promise<void> {
  await fetchEnvelope('/api/limousine/mx-invoices', 'Unable to create the invoice', jsonInit('POST', { kind, jobId, total }));
}

/** Send a queued invoice that waits on a retry at once (the server refuses when it may not). */
export async function sendMxInvoiceNow(kind: InvoiceJobKind, jobId: string): Promise<void> {
  await fetchEnvelope('/api/limousine/mx-invoices/send-now', 'Unable to send the invoice now', jsonInit('POST', { kind, jobId }));
}

export async function saveAccountMxCustomer(accountId: string, mxCustomer: string): Promise<void> {
  await fetchEnvelope(`/api/limousine/accounts/${accountId}/mx-customer`, 'Unable to save the Maximo customer number', jsonInit('PUT', { mxCustomer }));
}
