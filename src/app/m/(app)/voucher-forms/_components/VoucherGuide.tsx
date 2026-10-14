import VisitProgress from '@/components/mobile/kit/VisitProgress';
import type { Workflow } from '@/lib/mobile/workflows';

interface VoucherGuideProps {
  workflow: Workflow;
  /** Required signatures still missing — these block Issue. */
  missing: readonly string[];
  /** Required fields still blank — a reminder, not a blocker. */
  blank: readonly string[];
}

/**
 * Where this voucher stands — Details → signature stage(s) → Issue, per the
 * template's legs — and, prominently, what is still missing before it can be
 * issued. Shown while the voucher is a draft.
 */
export default function VoucherGuide({ workflow, missing, blank }: VoucherGuideProps) {
  return (
    <section aria-label="Voucher progress" className="card flex flex-col gap-3 px-4 py-3">
      <VisitProgress workflow={workflow} />
      {missing.length > 0 && (
        <div className="rounded-md border border-[var(--color-warning)]/40 bg-[var(--color-primary-50)] px-3 py-2">
          <p className="text-mobile-support font-semibold text-charcoal">Still needed before you can issue</p>
          <ul className="m-0 mt-1 list-disc pl-5 text-mobile-support text-charcoal">
            {missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {blank.length > 0 && (
        <p className="text-mobile-support text-neutral-700">
          <span className="font-semibold">Required on the paper form, still blank:</span> {blank.join(', ')}
        </p>
      )}
    </section>
  );
}
