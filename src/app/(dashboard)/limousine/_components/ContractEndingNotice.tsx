'use client';

import { useQuery } from '@tanstack/react-query';
import { daysLeftText, type EndingContract } from '@/lib/limousineContractNotice';
import { contractPeriodText } from './JobChargesPanel';

export const ENDING_CONTRACTS_QUERY_KEY = ['limousine-master-contracts-ending'] as const;

/** Top of the Limousine page: Master contracts ending in under 2 weeks, with the
 *  valid days left. Shows nothing when there are none (or they can't be loaded). */
export default function ContractEndingNotice({ onView }: { onView: () => void }) {
  const ending = useQuery<EndingContract[]>({
    queryKey: ENDING_CONTRACTS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch('/api/limousine/master-contracts/ending');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to load ending Master contracts');
      return json.data;
    },
    staleTime: 5 * 60_000,
  });
  const contracts = ending.data ?? [];
  if (!contracts.length) return null;

  return (
    <section role="status" aria-labelledby="lj-contract-notice-heading" className="card flex flex-wrap items-start justify-between gap-3 border-l-4 border-l-[var(--color-primary)] px-5 py-4">
      <div className="min-w-0 space-y-2">
        <h2 id="lj-contract-notice-heading" className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-primary)]">
          {contracts.length === 1 ? 'Master contract ending soon' : `${contracts.length} Master contracts ending soon`}
        </h2>
        <ul className="space-y-1 text-sm">
          {contracts.map((c) => (
            <li key={c.periodId} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-charcoal">{c.accountName}</span>
              <span className="text-neutral-500">{contractPeriodText(c.from, c.to)}</span>
              <span className={`font-semibold tabular-nums ${c.daysLeft <= 3 ? 'text-[var(--color-danger)]' : 'text-[var(--color-primary)]'}`}>· {daysLeftText(c.daysLeft)}</span>
            </li>
          ))}
        </ul>
      </div>
      <button type="button" onClick={onView}
        className="interactive shrink-0 rounded-md border border-[var(--color-warm-border)] px-3 py-1.5 text-sm font-semibold text-charcoal hover:border-[var(--color-primary)]">
        View Master Contracts
      </button>
    </section>
  );
}
