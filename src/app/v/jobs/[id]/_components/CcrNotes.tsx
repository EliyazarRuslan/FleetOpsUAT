import type { VendorJobDetail } from '../../../_lib/types';
import styles from '../../../_components/vendorShell.module.css';

/** What Goldbell's CCR asked for — read-only (contact details already redacted server-side). */
export default function CcrNotes({ job }: { job: Pick<VendorJobDetail, 'ccrScope' | 'ccrRemarks'> }) {
  return (
    <section aria-labelledby="ccr-heading" className={`${styles.ledgerSheet} px-5 pb-5 pt-6`}>
      <h2 id="ccr-heading" className="font-display text-xl font-medium text-charcoal">Work requested</h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-[8rem_1fr]">
        <dt className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Scope</dt>
        <dd className="whitespace-pre-line text-mobile-body text-charcoal">{job.ccrScope || 'No scope recorded.'}</dd>
        <dt className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Remarks</dt>
        <dd className="whitespace-pre-line border-l-2 border-primary pl-3 text-mobile-body text-charcoal">
          {job.ccrRemarks || 'No remarks.'}
        </dd>
      </dl>
    </section>
  );
}
