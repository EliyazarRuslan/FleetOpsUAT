'use client';

import type { ReactNode } from 'react';
import {
  additionalItemsSummary, formatTimeRange, jobTypeSummaryOf, MALAYSIA_DESTINATION_LABEL, parseLimousineNotes, SERVICE_TYPE_LABEL,
  type LocationType,
} from '@/lib/limousineTrip';
import { dropoffDateOf, mileageSummary, type Booking } from '../_lib/limousineBookings';
import { withOccurrenceKeys } from '../_lib/occurrenceKeys';

interface Stop { locationType: LocationType; detail: string }

const stopText = (s: Stop) => (s.locationType === 'AIRPORT' ? s.detail.split(' · ').join(' ') : s.detail);

function Stops({ list }: { list: Stop[] }) {
  if (!list.length) return '—';
  return withOccurrenceKeys(list, (s) => `${s.locationType}:${s.detail}`).map(({ item, key }, i) => (
    <span key={key} className="block">{list.length > 1 ? `${i + 1}. ` : ''}{stopText(item)}</span>
  ));
}

type Detail = [string, ReactNode];

function detailsOf(item: Pick<Booking, 'notes' | 'start_date' | 'end_date'>): Detail[] {
  const p = parseLimousineNotes(item.notes);
  const disposal = p.serviceType === 'DISPOSAL';
  const malaysia: Detail[] = disposal && p.malaysiaDestination ? [['Malaysia Disposal', MALAYSIA_DESTINATION_LABEL[p.malaysiaDestination]]] : [];
  const dropoff: Detail[] = disposal ? [] : [['Dropoff', <Stops key="dropoff" list={p.dropoffs} />]];
  const mileage: Detail[] = p.jobType === 'IN_HOUSE' && (p.startMileage != null || p.endMileage != null) ? [['Mileage', mileageSummary(p.startMileage, p.endMileage)]] : [];
  const time = p.pickupTime
    ? formatTimeRange(p.pickupTime, p.dropoffTime, { pickupDate: String(item.start_date).slice(0, 10), dropoffDate: dropoffDateOf(item), withStartDate: true })
    : '—';
  return [
    ['Type of service', p.serviceType ? SERVICE_TYPE_LABEL[p.serviceType] : '—'],
    ...malaysia,
    ['Time', time],
    ['Pickup', <Stops key="pickup" list={p.pickups} />],
    ...dropoff,
    ['Guest', [p.guestName, p.guestPhone].filter(Boolean).join(' · ') || '—'],
    ['Peak Event Period', p.peakEvent ? 'Yes' : 'No'],
    ['Additional items', additionalItemsSummary(p.items) || '—'],
    ['Discount', p.items.discountPercent ? `${p.items.discountPercent}%` : '—'],
    ['Job type', jobTypeSummaryOf(item.notes) ?? '—'],
    ...mileage,
    ['Job notes', p.notes ? <span className="whitespace-pre-wrap">{p.notes}</span> : '—'],
  ];
}

/** The ▾ panel under a job row — the job's stored details. */
export default function LimousineJobDetails({ item, id }: { item: Pick<Booking, 'notes' | 'start_date' | 'end_date'>; id: string }) {
  return (
    <dl id={id} className="mt-2 grid gap-x-4 gap-y-1.5 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
      {detailsOf(item).map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="label-th pt-0.5">{label}</dt>
          <dd className="break-words text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
