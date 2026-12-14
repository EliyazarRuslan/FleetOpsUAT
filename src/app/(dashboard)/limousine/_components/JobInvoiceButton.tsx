'use client';

import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import type { InvoiceJobKind } from '@/lib/limoInvoice/types';
import { fetchMxInvoices, invoiceBadgeOf, invoiceKey, invoiceRefetchMs, invoicesByJob, MX_INVOICES_QUERY_KEY } from '../_lib/mxInvoices';

/** Every job's invoice, fetched once for the page (rows share the query). */
export function useMxInvoices() {
  const query = useQuery({
    queryKey: MX_INVOICES_QUERY_KEY,
    queryFn: fetchMxInvoices,
    refetchInterval: (q) => invoiceRefetchMs(q.state.data?.data),
  });
  return invoicesByJob(query.data?.data);
}

/** On a job row: the invoice pill (number / sending / failed) and the button
 *  that opens the invoice panel. Shown for Completed jobs, and for any job
 *  that already has an invoice. */
export default function JobInvoiceButton({ kind, jobId, completed, open, controls, onToggle }: {
  kind: InvoiceJobKind;
  jobId: string;
  completed: boolean;
  open: boolean;
  /** id of the panel this button opens. */
  controls: string;
  onToggle: () => void;
}) {
  const invoice = useMxInvoices().get(invoiceKey(kind, jobId));
  if (!completed && !invoice) return null;
  const badge = invoiceBadgeOf(invoice);
  return (
    <>
      {badge && <StatusBadge tone={badge.tone} size="sm">{badge.label}</StatusBadge>}
      <Button type="button" variant={open ? 'primary' : 'outline'} size="sm" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
        {invoice ? 'Invoice' : 'Create Invoice'}
      </Button>
    </>
  );
}
