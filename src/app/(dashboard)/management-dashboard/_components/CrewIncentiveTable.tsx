'use client';

import Link from 'next/link';
import EmptyState from '@/components/ui/EmptyState';
import type { CrewIncentive } from '@/lib/managementDashboard/types';
import { incentivesHref } from '@/components/incentives/incentivesLink';
import { money } from '../_lib/format';

const HEADS = ['Crew', 'Detailing', 'Recovery', 'Of which roster', 'Deductions', 'Total', 'Time record'];

/** Per-crew payout figures, straight from the same ledger the Incentives page reads. */
/** Each row opens that person's time record for the same month on /incentives. */
export default function CrewIncentiveTable({ crew, month }: { crew: CrewIncentive[]; month: string }) {
  if (crew.length === 0) return <EmptyState compact bare title="No incentive rows for this month" />;

  return (
    <div className="max-h-[460px] overflow-auto">
      <table className="w-full border-collapse" aria-label="Crew incentive payout">
        <thead className="dash-sticky-head sticky top-0 z-10">
          <tr>
            {HEADS.map((head, index) => (
              <th key={head} scope="col" className={`label-th px-2 py-2 ${index === 0 ? 'pl-3 text-left' : 'text-right'}`}>{head}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {crew.map((row) => (
            <tr key={row.mobileUserId} className="border-t border-[var(--color-warm-border)]">
              <th scope="row" className="py-2 pl-3 pr-2 text-left text-sm font-semibold text-charcoal">
                <span className="block max-w-[9rem] truncate xl:max-w-[14rem]" title={row.name}>{row.name}</span>
              </th>
              <td className="px-2 py-2 text-right text-sm tabular-nums text-neutral-600">{money(row.detailing)}</td>
              <td className="px-2 py-2 text-right text-sm tabular-nums text-neutral-600">{money(row.recovery)}</td>
              <td className="px-2 py-2 text-right text-sm tabular-nums text-neutral-500">{money(row.rosterDuty)}</td>
              <td className="px-2 py-2 text-right text-sm tabular-nums text-[var(--status-danger-fg)]">{row.deductions ? money(row.deductions) : '—'}</td>
              <td className="px-2 py-2 text-right text-sm font-bold tabular-nums text-charcoal">{money(row.total)}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right align-middle">
                <Link href={incentivesHref({ month, crew: row.mobileUserId })} aria-label={`Open time record for ${row.name}`} className="interactive rounded-sm text-sm font-medium text-[var(--color-primary-accessible)] hover:underline">
                  Open time record
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
