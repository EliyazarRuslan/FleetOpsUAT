import { APPROVAL_STATUS } from '@/lib/mobile/statusLanguage';
import type { StatementSummary } from '../_lib/summary';
import { sgd } from '../_lib/types';

function Line({ label, hint, amount, strong }: { label: string; hint?: string; amount: number; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="min-w-0">
        <span className="block text-mobile-support font-semibold text-charcoal">{label}</span>
        {hint && <span className="block text-mobile-label text-neutral-600">{hint}</span>}
      </dt>
      <dd className={strong ? 'text-xl font-semibold tabular-nums text-charcoal' : 'text-mobile-body font-semibold tabular-nums text-charcoal'}>
        {sgd(amount)}
      </dd>
    </div>
  );
}

const jobsText = (n: number) => `${n} job${n === 1 ? '' : 's'}`;

/**
 * Personal summary for the period: job activity, then each money bucket on
 * its own line — awaiting approval, approved, expenses declared. Approval is
 * not payment, and the statement has no payment data, so nothing says "Paid".
 */
export default function StatementSummaryCard({ summary, periodLabel }: { summary: StatementSummary; periodLabel: string }) {
  const { allowance } = summary;
  return (
    <section aria-labelledby="statement-summary" className="card px-4 py-4">
      <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Your work · {periodLabel}</p>
      <h2 id="statement-summary" className="m-0 text-2xl font-semibold tabular-nums text-charcoal">
        {jobsText(summary.jobs)}
      </h2>
      <dl className="m-0 mt-2 divide-y divide-[var(--color-warm-border)]">
        <Line
          label={`Allowance — ${APPROVAL_STATUS.pending.label.toLowerCase()}`}
          hint={jobsText(allowance.pending.jobs)}
          amount={allowance.pending.amount}
          strong
        />
        <Line label="Allowance — approved" hint={jobsText(allowance.approved.jobs)} amount={allowance.approved.amount} strong />
        {summary.majorClaims > 0 && (
          <Line label="Major job claims" hint="Included in the allowance above" amount={summary.majorClaims} />
        )}
        <Line label="Expenses declared" hint="Entered on your reports — not a reimbursement" amount={summary.expenses} />
        {allowance.rejected.jobs > 0 && (
          <Line label="Rejected" hint={`${jobsText(allowance.rejected.jobs)} · not counted`} amount={allowance.rejected.amount} />
        )}
      </dl>
      <p className="mt-2 text-mobile-label text-neutral-600">
        Approved means Finance approved the claim. Payment is not shown here.
      </p>
    </section>
  );
}
