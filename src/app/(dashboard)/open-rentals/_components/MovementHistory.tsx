'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { useRentalEvents } from './useRentalEvents';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-SG', {
      day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore',
    });
  } catch {
    return iso;
  }
}

function eventTone(eventType: string): 'success' | 'info' | 'neutral' {
  const t = eventType.toUpperCase();
  if (t.includes('IN')) return 'success';
  if (t.includes('OUT')) return 'info';
  return 'neutral';
}

interface MovementHistoryProps {
  vehicleNumber: string | null;
  enabled?: boolean;
}

/** Renders the rental_events movement log for a vehicle. */
export default function MovementHistory({ vehicleNumber, enabled = true }: MovementHistoryProps) {
  const { data, isPending, isError, error } = useRentalEvents(vehicleNumber, enabled);
  const events = data?.data ?? [];

  if (!vehicleNumber) {
    return <p className="text-sm text-neutral-500">Select a vehicle to view its movement history.</p>;
  }

  if (isPending) {
    return (
      <div className="space-y-2" aria-hidden>
        {[0, 1, 2].map((i) => (
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- skeleton placeholders
          <div key={i} className="h-12 animate-pulse rounded-lg bg-neutral-100" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <p className="text-sm text-[var(--status-warning-fg)]">
        {error instanceof Error ? error.message : 'Could not load movement history.'}
      </p>
    );
  }

  if (events.length === 0) {
    return <p className="text-sm text-neutral-500">No movement events recorded for {vehicleNumber}.</p>;
  }

  return (
    <ol className="space-y-2">
      {events.map((ev, idx) => (
        <li
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- events have no stable id in the contract; createdAt+index is the best available key
          key={`${ev.createdAt}-${idx}`}
          className="rounded-lg border border-neutral-100 bg-surface-raised px-3 py-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <StatusBadge tone={eventTone(ev.eventType)} size="sm">{ev.eventType}</StatusBadge>
            <span className="text-xs text-neutral-400">{formatTime(ev.createdAt)}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
            {ev.mileageReading != null && (
              <span><span className="font-semibold text-ink">Mileage:</span> {ev.mileageReading.toLocaleString()} km</span>
            )}
            {ev.fuelLevel && <span><span className="font-semibold text-ink">Fuel:</span> {ev.fuelLevel}</span>}
            {ev.performedByName && <span><span className="font-semibold text-ink">By:</span> {ev.performedByName}</span>}
            {ev.voucherRef && <span className="text-primary-accessible"><span className="font-semibold">Voucher:</span> {ev.voucherRef}</span>}
          </div>
          {ev.notes && <p className="mt-1 text-xs text-neutral-500">{ev.notes}</p>}
        </li>
      ))}
    </ol>
  );
}
