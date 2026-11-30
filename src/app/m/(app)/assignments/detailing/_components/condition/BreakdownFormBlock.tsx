'use client';

import Button from '@/components/ui/Button';
import { jobVoucherTypeForKind, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { OpenVoucherLink } from './JobConditionParts';

const CONFLICT_HINT = 'It stays as this job’s record — you can still submit.';
const NOTE_CLASS = 'm-0 rounded-md bg-[var(--status-neutral-bg)] px-3 py-2 text-mobile-support text-[var(--color-charcoal)]';
const ALERT_CLASS =
  'm-0 rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]';

export interface BreakdownFormBlockProps {
  headingId: string;
  /** The job's Service Breakdown Form, or null until it is started. */
  voucher: JobVoucherRef | null;
  viewerOnly: boolean;
  start: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>;
  starting: boolean;
  startError: string;
  /** The job's exchange form is signed or marked — it stays the record; this form is not made. */
  conflict: string | null;
  /** Runs before Open voucher leaves the job form (the page saves it); false = stay. */
  onBeforeLeave?: () => Promise<boolean>;
}

/**
 * Fixed on site / Outsourced recovery: the Service Breakdown Form in place of
 * the exchange form's damage marking — its number and Open voucher, or Start
 * the form before it exists. A signed exchange form on the job blocks it.
 */
export default function BreakdownFormBlock(p: BreakdownFormBlockProps) {
  const begin = () => {
    p.start(jobVoucherTypeForKind('breakdown')).catch(() => undefined); // the hook shows the reason
  };
  return (
    <section aria-labelledby={p.headingId} className="flex flex-col gap-3 border-t border-[var(--color-warm-border)] pt-4">
      <h4 id={p.headingId} className="m-0 text-mobile-caption font-semibold text-neutral-700">
        Service Breakdown Form
      </h4>
      {p.conflict ? (
        <p role="status" className={NOTE_CLASS}>{`${p.conflict} ${CONFLICT_HINT}`}</p>
      ) : (
        <BreakdownFormActions {...p} onStart={begin} />
      )}
    </section>
  );
}

function BreakdownFormActions(p: BreakdownFormBlockProps & { onStart: () => void }) {
  if (p.voucher) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-mobile-support text-neutral-700">{p.voucher.voucherNo}</span>
        <OpenVoucherLink voucherId={p.voucher.id} onBeforeLeave={p.onBeforeLeave} />
      </div>
    );
  }
  if (p.viewerOnly) return <p className="m-0 text-mobile-support text-neutral-600">Not started yet.</p>;
  return (
    <div className="flex flex-col gap-2">
      {p.startError && <p role="alert" className={ALERT_CLASS}>{p.startError}</p>}
      <Button type="button" variant="command" onClick={p.onStart} disabled={p.starting} className="self-start">
        {p.starting ? 'Starting…' : 'Start the form'}
      </Button>
    </div>
  );
}
