import { shortDay } from '../_lib/period';
import { sgd, type StatementRow } from '../_lib/types';

const STATUS_STYLES: Record<string, string> = {
  APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-red-50 text-red-600',
  PENDING: 'bg-amber-50 text-amber-700',
};

function AmountLine({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex justify-between text-neutral-600">
      <dt>{label}</dt>
      <dd className="tabular-nums">{sgd(amount)}</dd>
    </div>
  );
}

/** "Planned 10 Oct" when the job was done on another day than the planner date. */
function plannedNote(row: StatementRow): string | null {
  if (!row.jobDate || !row.workDate || row.jobDate === row.workDate) return null;
  return `Planned ${shortDay(row.jobDate)}`;
}

/** One claimed job — allowance breakdown under a plate/company/status header. */
export default function StatementRowCard({ row }: { row: StatementRow }) {
  const expenses = row.vehExpenseAmount + row.rplExpenseAmount;
  const base = Math.max(0, row.tripAllowanceTotal - row.majorClaimAmount);
  const details = row.numDetails ? ` · ${row.numDetails} detail${row.numDetails === 1 ? '' : 's'}` : '';
  const planned = plannedNote(row);
  return (
    <li className="card space-y-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--color-charcoal)]">
            {row.vehicleNumber ?? row.detailId ?? row.jobId}
          </p>
          <p className="truncate text-xs text-neutral-500">
            {[row.company, planned].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-sm px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label ${STATUS_STYLES[row.approvalStatus] ?? STATUS_STYLES.PENDING}`}
        >
          {row.approvalStatus}
        </span>
      </div>

      <dl className="space-y-1 border-t border-[var(--color-warm-border)] pt-2 text-xs">
        <AmountLine label={`Trip allowance${details}`} amount={base} />
        {row.majorClaimAmount > 0 && (
          <AmountLine label={`Major job claim${row.majorClaimTier ? ` (${row.majorClaimTier})` : ''}`} amount={row.majorClaimAmount} />
        )}
        {expenses > 0 && <AmountLine label="Expenses declared" amount={expenses} />}
        <div className="flex justify-between border-t border-[var(--color-warm-border)] pt-1 font-semibold text-[var(--color-charcoal)]">
          <dt>Total allowance</dt>
          <dd className="tabular-nums">{sgd(row.tripAllowanceTotal)}</dd>
        </div>
      </dl>
    </li>
  );
}
