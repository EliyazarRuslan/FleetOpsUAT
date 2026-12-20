'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import type { InvoiceStage } from '../_lib/jobList';
import { INVOICE_STAGE_BADGE, INVOICE_STAGE_LABEL, JOB_STATUS_TONE, type JobStatusKind } from '../_lib/statusStyle';

/** A job row's status pill: Unassigned · Assigned · Farm-Out Assigned · Completed, and a
 *  Completed job moves on to Invoice Created, then Invoice Billed, as its Maximo invoice does. */
export default function JobStatusPill({ kind, label, invoice }: { kind: JobStatusKind; label: string; invoice?: InvoiceStage | null }) {
  if (kind === 'COMPLETED' && invoice) {
    const badge = INVOICE_STAGE_BADGE[invoice];
    return <StatusBadge status={INVOICE_STAGE_LABEL[invoice]} tone={badge.tone} className={badge.className} size="sm" />;
  }
  return <StatusBadge status={label} tone={JOB_STATUS_TONE[kind]} size="sm" />;
}
