'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { DAY_TYPE_LABEL, ROSTER_SLOTS, SLOT_LABEL, type RosterCrewMember, type RosterRate, type RosterSlot } from '@/lib/breakdownRoster/types';
import EmptyState from '@/components/ui/EmptyState';
import { fmtDate } from '@/lib/format/date';
import { formatCurrency } from '@/lib/utils';
import { RATE_COLUMNS, groupBySlot, sortRates } from '../_lib/rates.helpers';
import { crewName } from '../_lib/rosterGrid.helpers';

interface Props {
  rates: readonly RosterRate[];
  crew: readonly RosterCrewMember[];
  today: string;
}


/** Section band for one slot — shared by the view table and the editor. */
export function SlotBand({ slot, count, action }: { slot: RosterSlot; count: number; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--color-warm-border)] bg-neutral-50/80 px-4 py-2.5">
      <div className="flex items-baseline gap-2">
        <h3 className="section-title">{SLOT_LABEL[slot]}</h3>
        <span className="text-xs text-neutral-400">{count} rate{count === 1 ? '' : 's'}</span>
      </div>
      {action}
    </div>
  );
}

function RateViewRow({ rate, crew, today }: { rate: RosterRate; crew: readonly RosterCrewMember[]; today: string }) {
  const expired = rate.effectiveTo !== null && rate.effectiveTo < today;
  const upcoming = rate.effectiveFrom > today;
  const muted = expired ? 'text-neutral-400' : 'text-charcoal';
  return (
    <tr className={`border-t border-[var(--color-warm-border)] ${expired ? 'bg-neutral-50/60' : 'bg-white'}`}>
      <td className={`px-4 py-2.5 text-sm font-medium ${muted}`}>{DAY_TYPE_LABEL[rate.dayType]}</td>
      <td className={`px-4 py-2.5 text-sm tabular-nums ${expired ? 'text-neutral-400' : 'font-semibold text-charcoal'}`}>{formatCurrency(rate.amount)}</td>
      <td className={`px-4 py-2.5 text-sm tabular-nums ${muted}`}>{fmtDate(rate.effectiveFrom)}</td>
      <td className="px-4 py-2.5 text-sm tabular-nums">
        {rate.effectiveTo ? <span className={muted}>{fmtDate(rate.effectiveTo)}</span> : <StatusBadge tone={upcoming ? 'info' : 'success'} size="sm">{upcoming ? 'Upcoming' : 'Open'}</StatusBadge>}
      </td>
      <td className="px-4 py-2.5 text-sm">
        {rate.userId ? <span className="font-medium text-charcoal">{crewName(crew, rate.userId)}</span> : <span className="text-neutral-400">Everyone</span>}
      </td>
      <td className="px-4 py-2.5 text-xs text-neutral-500">{rate.note ?? ''}</td>
    </tr>
  );
}

/** Read-only rate card, one band per slot. */
export default function RatesTable({ rates, crew, today }: Props) {
  const grouped = groupBySlot(rates);
  return (
    <div className="space-y-4">
      {ROSTER_SLOTS.map((slot) => (
        <section key={slot} className="card overflow-hidden" aria-label={`${SLOT_LABEL[slot]} rates`}>
          <SlotBand slot={slot} count={grouped[slot].length} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr>{RATE_COLUMNS.map((c) => <th key={c} scope="col" className="label-th px-4 py-2">{c}</th>)}</tr>
              </thead>
              <tbody>
                {grouped[slot].length === 0 && (
                  <tr><td colSpan={RATE_COLUMNS.length} className="border-t border-[var(--color-warm-border)] px-4 py-3"><EmptyState compact bare title="No rates — this slot is unpaid" /></td></tr>
                )}
                {sortRates(grouped[slot]).map((rate) => <RateViewRow key={rate.id} rate={rate} crew={crew} today={today} />)}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
