/** Limousine / Chauffeur job → Maximo invoice, as the screens read it. */
import type { SemanticTone } from '@/components/ui/statusTones';
import type { DraftBlocker } from '@/lib/limoInvoice/draft';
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

export interface InvoiceBadge { label: string; tone: SemanticTone }

/** The pill on a job row: the invoice number once Maximo has issued it. */
export function invoiceBadgeOf(invoice: InvoiceSummary | undefined): InvoiceBadge | null {
  if (!invoice) return null;
  if (invoice.status === 'QUEUED') return { label: 'Invoice sending', tone: 'info' };
  if (invoice.status === 'FAILED') return { label: 'Invoice failed', tone: 'danger' };
  // Made in mock mode: nothing is in Maximo, so it must not read as invoiced.
  if (invoice.test) return { label: `Test ${invoice.invoiceNo ?? 'invoice'}`, tone: 'neutral' };
  return { label: invoice.invoiceNo ?? 'Invoiced', tone: invoice.amountMatches === false ? 'warning' : 'success' };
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

export async function saveAccountMxCustomer(accountId: string, mxCustomer: string): Promise<void> {
  await fetchEnvelope(`/api/limousine/accounts/${accountId}/mx-customer`, 'Unable to save the Maximo customer number', jsonInit('PUT', { mxCustomer }));
}
