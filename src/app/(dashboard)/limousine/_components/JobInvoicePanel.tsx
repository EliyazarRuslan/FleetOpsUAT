'use client';

import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import type { InvoiceJobKind, InvoiceSummary } from '@/lib/limoInvoice/types';
import {
  createMxInvoice, fetchInvoicePreview, formatMoney, formatSentAt, MX_INVOICES_QUERY_KEY, mxInvoicePreviewKey, panelStateOf, retryWaitOf,
  sendMxInvoiceNow, standingInvoice, type InvoicePreviewData, type RetryWait,
} from '../_lib/mxInvoices';
import { withOccurrenceKeys } from '../_lib/occurrenceKeys';

const NOTE = 'text-xs text-neutral-500';
const WARNING = 'rounded-md bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]';
const DANGER = 'rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="label-th pt-0.5">{label}</dt>
      <dd className="break-words text-ink">{children}</dd>
    </div>
  );
}

/** What will be (or was) sent: one line per charge, then the pre-GST total. */
function RequestLines({ preview }: { preview: InvoicePreviewData }) {
  if (!preview.lines.length) return null;
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Invoice lines sent to Maximo</caption>
      <thead>
        <tr className="border-b border-[var(--color-warm-border)] text-left">
          <th scope="col" className="label-th py-1.5 font-semibold">{preview.feeType ?? 'Line'}</th>
          <th scope="col" className="label-th py-1.5 text-right font-semibold">Amount</th>
        </tr>
      </thead>
      <tbody>
        {withOccurrenceKeys(preview.lines, (line) => `${line.description}|${line.amount}`).map(({ item: line, key }) => (
          <tr key={key} className="border-b border-neutral-100">
            <td className="py-1.5 pr-3 text-ink">{line.description}</td>
            <td className="py-1.5 text-right tabular-nums text-ink">{formatMoney(line.amount)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" className="py-2 text-left text-sm font-semibold text-ink">Total before GST</th>
          <td className="py-2 text-right text-base font-bold tabular-nums text-ink">{formatMoney(preview.total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function SentInvoice({ invoice, chargesChanged, currentTotal }: { invoice: InvoiceSummary; chargesChanged: boolean; currentTotal: string }) {
  return (
    <div className="space-y-3">
      <p className="text-2xl font-bold tracking-tight text-ink">{invoice.invoiceNo ?? '—'}</p>
      {invoice.test && <p role="status" className={WARNING}>Test invoice — made in test mode. Nothing was sent to Maximo.</p>}
      <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
        <Fact label="Status in Maximo">{invoice.test ? 'Not in Maximo' : <>{invoice.invoiceStatus ?? '—'} — route it to BILLED in Maximo</>}</Fact>
        <Fact label="Sales order">{invoice.salesOrder ?? '—'}</Fact>
        <Fact label="Customer">{invoice.mxCustomer}</Fact>
        <Fact label="Before GST">{formatMoney(invoice.preTax)}</Fact>
        <Fact label="GST">{formatMoney(invoice.gst)}</Fact>
        <Fact label="Total">{formatMoney(invoice.total)}</Fact>
        <Fact label="Created">{formatSentAt(invoice.sentAt)}</Fact>
      </dl>
      {invoice.amountMatches === false && (
        <p role="alert" className={WARNING}>
          Maximo holds {formatMoney(invoice.preTax)} before GST, but FleetOps sent {formatMoney(invoice.expectedPreTax)}. Check the invoice in Maximo before billing.
        </p>
      )}
      {chargesChanged && (
        <p role="alert" className={WARNING}>
          The job charges changed after this invoice was created: now {formatMoney(currentTotal)}, invoiced {formatMoney(invoice.expectedPreTax)}. The Maximo invoice was not changed — correct it there.
        </p>
      )}
    </div>
  );
}

/** The send button, with one confirming step: an invoice number cannot be taken back. */
function CreateControls({ label, total, customer, pending, onCreate }: { label: string; total: string; customer: string; pending: boolean; onCreate: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) return <Button type="button" onClick={() => setConfirming(true)} disabled={pending}>{label}</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-ink">Create a Maximo invoice for <strong>{formatMoney(total)}</strong> before GST, billed to <strong>{customer}</strong>? It takes a real invoice number.</p>
      <Button type="button" onClick={() => { setConfirming(false); onCreate(); }} disabled={pending}>{pending ? 'Sending...' : 'Yes, create invoice'}</Button>
      <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={pending}>Not now</Button>
    </div>
  );
}

interface SendNow { pending: boolean; error: string | null; run: () => void }

/** Between tries: when the next one goes by itself, and the button that sends it at once. */
function RetryWaitNote({ wait, sendNow }: { wait: RetryWait; sendNow: SendNow }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className={NOTE}>
        The next try goes by itself in {wait.nextTry}.
        {wait.sendNowIn && <> You can send it now in {wait.sendNowIn} — Maximo may still be working on the last try.</>}
      </p>
      {wait.canSendNow && <Button type="button" variant="outline" onClick={sendNow.run} disabled={sendNow.pending}>{sendNow.pending ? 'Sending...' : 'Send now'}</Button>}
    </div>
  );
}

/** The invoice is queued: what is on its way, and anything that holds it up. */
function SendingInvoice({ invoice, preview, sendNow }: { invoice: InvoiceSummary; preview: InvoicePreviewData; sendNow: SendNow }) {
  const wait = retryWaitOf(preview, invoice);
  return (
    <div className="space-y-2">
      <p role="status" className="text-sm font-semibold text-ink">{preview.unavailable || wait ? 'Waiting to be sent' : 'Sending to Maximo'} — {formatMoney(invoice.expectedPreTax)} before GST, customer {invoice.mxCustomer}.</p>
      {preview.unavailable && <p role="alert" className={WARNING}>{preview.unavailable} It is sent once that is fixed.</p>}
      {!preview.unavailable && !wait && <p className={NOTE}>Usually under two minutes. The invoice number appears here by itself.</p>}
      {invoice.lastError && <p className={WARNING}>Attempt {invoice.attempts} did not go through ({invoice.lastError}). FleetOps will try again.</p>}
      {wait && <RetryWaitNote wait={wait} sendNow={sendNow} />}
      {/* Only while it still waits: once it has gone (or failed), the refusal is history. */}
      {wait && sendNow.error && <p role="alert" className={DANGER}>{sendNow.error}</p>}
      {preview.chargesChanged && (
        <p role="alert" className={WARNING}>
          The job charges changed after this invoice was requested: now {formatMoney(preview.total)}. It is being sent with {formatMoney(invoice.expectedPreTax)} — correct the invoice in Maximo once it is created.
        </p>
      )}
    </div>
  );
}

/** "C00000430 — Example Mobility Pte Ltd", so a wrong number shows as a wrong name. */
function customerLabel(preview: InvoicePreviewData): string {
  if (!preview.mxCustomer) return 'not set';
  return preview.mxCustomerName ? `${preview.mxCustomer} — ${preview.mxCustomerName}` : `${preview.mxCustomer} (not in the FleetOps customer list — check the number)`;
}

/** Above the lines of an invoice not yet in Maximo: why the last try failed, a
 *  test row it would replace, and who is billed. */
function DraftFacts({ preview, failed }: { preview: InvoicePreviewData; failed: InvoiceSummary | null }) {
  const replacedTest = standingInvoice(preview) ? null : preview.invoice;
  return (
    <>
      {failed && <p role="alert" className={DANGER}>Maximo did not accept this invoice: {failed.lastError || 'no reason given'}. Fix the cause, then send it again.</p>}
      {replacedTest && <p className={NOTE}>This job has a test invoice ({replacedTest.invoiceNo ?? 'not sent'}) from test mode. Creating the invoice now replaces it with the real one.</p>}
      <p className={NOTE}>
        Customer <span className="font-semibold text-ink">{customerLabel(preview)}</span>
        {' · '}Cost centre <span className="font-semibold text-ink">{preview.costCentre || '—'}</span>
        {' · '}Account <span className="font-semibold text-ink">{preview.accountName || '—'}</span>
      </p>
    </>
  );
}

/** Below the lines: what blocks the invoice, or the button that creates it. */
function DraftActions({ preview, label, pending, error, onCreate }: { preview: InvoicePreviewData; label: string; pending: boolean; error: string | null; onCreate: () => void }) {
  const blocked = preview.blockers.length > 0;
  return (
    <>
      {blocked && (
        <ul role="alert" className={`${DANGER} list-disc space-y-1 pl-6`}>
          {preview.blockers.map((blocker) => <li key={blocker.code}>{blocker.message}</li>)}
        </ul>
      )}
      {preview.unavailable && <p className={NOTE}>{preview.unavailable}</p>}
      {error && <p role="alert" className={DANGER}>{error}</p>}
      {!preview.unavailable && !blocked && <CreateControls label={label} total={preview.total} customer={customerLabel(preview)} pending={pending} onCreate={onCreate} />}
      {preview.mode === 'mock' && <p className={NOTE}>Test mode: nothing is sent to Maximo; the invoice number will start with MOCK.</p>}
    </>
  );
}

function PanelBody({ preview, pending, error, onCreate, sendNow }: { preview: InvoicePreviewData; pending: boolean; error: string | null; onCreate: () => void; sendNow: SendNow }) {
  const state = panelStateOf(preview);
  const invoice = standingInvoice(preview);
  if (state === 'sent' && invoice) return <SentInvoice invoice={invoice} chargesChanged={preview.chargesChanged} currentTotal={preview.total} />;
  if (state === 'sending' && invoice) return <SendingInvoice invoice={invoice} preview={preview} sendNow={sendNow} />;
  const failed = state === 'failed' ? invoice : null;
  return (
    <div className="space-y-3">
      <DraftFacts preview={preview} failed={failed} />
      <RequestLines preview={preview} />
      <DraftActions preview={preview} label={failed ? 'Send again' : 'Create invoice in Maximo'} pending={pending} error={error} onCreate={onCreate} />
    </div>
  );
}

/** Under a Completed job's row: what the Maximo invoice will carry, the button
 *  that creates it, and — once created — its number and amounts. */
export default function JobInvoicePanel({ kind, jobId, id }: { kind: InvoiceJobKind; jobId: string; id: string }) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: mxInvoicePreviewKey(kind, jobId),
    queryFn: () => fetchInvoicePreview(kind, jobId),
    // While the invoice is on its way, look again every few seconds.
    refetchInterval: (query) => (query.state.data?.invoice?.status === 'QUEUED' ? 5_000 : false),
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: mxInvoicePreviewKey(kind, jobId) });
    await queryClient.invalidateQueries({ queryKey: MX_INVOICES_QUERY_KEY });
  };
  const create = useMutation({
    // The total on screen at the moment of confirming goes with the request.
    mutationFn: (total: string) => createMxInvoice(kind, jobId, total),
    onSettled: refresh,
  });
  const hurry = useMutation({ mutationFn: () => sendMxInvoiceNow(kind, jobId), onSettled: refresh });
  const sendNow: SendNow = { pending: hurry.isPending, error: hurry.isError ? hurry.error.message : null, run: () => hurry.mutate() };
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className="mt-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3">
      <h3 id={headingId} className="mb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">Maximo invoice</h3>
      {preview.isError && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{preview.error.message}</p>}
      {preview.isLoading && <p className="text-sm text-neutral-500">Loading invoice...</p>}
      {preview.data && <PanelBody preview={preview.data} pending={create.isPending} error={create.isError ? create.error.message : null} onCreate={() => preview.data && create.mutate(preview.data.total)} sendNow={sendNow} />}
    </section>
  );
}
