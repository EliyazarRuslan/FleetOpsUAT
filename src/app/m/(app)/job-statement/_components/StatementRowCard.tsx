import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { approvalWord } from '@/lib/mobile/statusLanguage';
import { shortDay } from '../_lib/period';
import { rowReferences } from '../_lib/summary';
import { sgd, type StatementRow } from '../_lib/types';

function AmountLine({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex justify-between gap-3 text-neutral-700">
      <dt>{label}</dt>
      <dd className="tabular-nums">{sgd(amount)}</dd>
    </div>
  );
}

/** "Worked 12 Oct · planned 10 Oct" — the work day, plus the planner day when different. */
function workedLine(row: StatementRow): string | null {
  if (!row.workDate) return null;
  const planned = row.jobDate && row.jobDate !== row.workDate ? ` · planned ${shortDay(row.jobDate)}` : '';
  return `Worked ${shortDay(row.workDate)}${planned}`;
}

/**
 * One claimed job, traceable to the work: plate, job reference, work day and
 * customer; the office's decision as a status word; the allowance breakdown.
 * Expenses declared are listed apart — they are not part of the allowance.
 */
export default function StatementRowCard({ row }: { row: StatementRow }) {
  const expenses = row.vehExpenseAmount + row.rplExpenseAmount;
  const base = Math.max(0, row.tripAllowanceTotal - row.majorClaimAmount);
  const details = row.numDetails ? ` · ${row.numDetails} detail${row.numDetails === 1 ? '' : 's'}` : '';
  const worked = workedLine(row);
  return (
    <li className="card flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="text-mobile-body font-bold tracking-label text-charcoal">{row.vehicleNumber ?? 'No plate recorded'}</p>
          <StatusWordBadge word={approvalWord(row.approvalStatus)} className="mt-0.5" />
        </div>
        {/* References run full width (not beside the badge) so a ref never breaks mid-code. */}
        {rowReferences(row).map((ref) => (
          <p key={ref} className="break-words text-mobile-support tabular-nums text-neutral-600">{ref}</p>
        ))}
        <p className="break-words text-mobile-support text-neutral-600">{[worked, row.company].filter(Boolean).join(' · ')}</p>
      </div>

      <dl className="m-0 space-y-1 border-t border-[var(--color-warm-border)] pt-2 text-mobile-support">
        <AmountLine label={`Trip allowance${details}`} amount={base} />
        {row.majorClaimAmount > 0 && (
          <AmountLine label={`Major job claim${row.majorClaimTier ? ` (${row.majorClaimTier})` : ''}`} amount={row.majorClaimAmount} />
        )}
        <div className="flex justify-between gap-3 border-t border-[var(--color-warm-border)] pt-1 font-semibold text-charcoal">
          <dt>Allowance</dt>
          <dd className="tabular-nums">{sgd(row.tripAllowanceTotal)}</dd>
        </div>
        {expenses > 0 && <AmountLine label="Expenses declared" amount={expenses} />}
      </dl>
    </li>
  );
}
