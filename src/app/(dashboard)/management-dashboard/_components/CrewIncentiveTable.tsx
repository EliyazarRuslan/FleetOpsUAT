'use client';

import Link from 'next/link';
import type { CrewIncentive } from '@/lib/managementDashboard/types';
import { money } from '../_lib/format';

const HEADS = ['Crew', 'Detailing', 'Recovery', 'of which roster', 'Deductions', 'Total', ''];

/** Per-crew payout figures, straight from the same ledger the Incentives page reads. */
export default function CrewIncentiveTable({ crew }: { crew: CrewIncentive[] }) {
  if (crew.length === 0) return <p className="py-10 text-center text-xs text-neutral-400">No incentive rows for this month</p>;

  return (
    <div className="max-h-[460px] overflow-auto">
      <table className="w-full min-w-[44rem] border-collapse" aria-label="Crew incentive payout">
        <thead className="dash-sticky-head sticky top-0 z-10">
          <tr>
            {HEADS.map((head, index) => (
              <th key={head || 'link'} scope="col" className={`label-th px-2 py-2 ${index === 0 ? 'pl-3 text-left' : 'text-right'}`}>{head}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {crew.map((row) => (
            <tr key={row.mobileUserId} className="border-t border-[var(--color-warm-border)]">
              <th scope="row" className="max-w-[14rem] truncate py-2 pl-3 pr-2 text-left text-xs font-semibold text-charcoal" title={row.name}>{row.name}</th>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{money(row.detailing)}</td>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{money(row.recovery)}</td>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-500">{money(row.rosterDuty)}</td>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-[var(--status-danger-fg)]">{row.deductions ? money(row.deductions) : '—'}</td>
              <td className="px-2 py-2 text-right text-sm font-bold tabular-nums text-charcoal">{money(row.total)}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right align-middle">
                <Link href="/incentives" className="interactive rounded-sm text-3xs font-semibold text-[var(--color-primary-accessible)] hover:underline">
                  Open ledger
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
