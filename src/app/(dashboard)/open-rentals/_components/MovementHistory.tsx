'use client';

import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';

export interface RentalEvent {
  eventType: string;
  mileageReading: number | null;
  fuelLevel: string | null;
  performedByName: string | null;
  notes: string | null;
  createdAt: string;
  voucherRef?: string | null;
}

interface EventsResponse {
  success: boolean;
  data?: RentalEvent[];
  error?: string;
}

export function useRentalEvents(vehicleNumber: string | null, enabled = true) {
  return useQuery<EventsResponse>({
    queryKey: ['rental-events', vehicleNumber],
    queryFn: async () => {
      const res = await fetch(`/api/rentals/${encodeURIComponent(vehicleNumber ?? '')}/events`);
      const json = (await res.json()) as EventsResponse;
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to load movement history');
      return json;
    },
    enabled: enabled && Boolean(vehicleNumber),
    staleTime: 30_000,
    retry: false,
  });
}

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
      <p className="text-sm text-amber-700">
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
          className="rounded-lg border border-neutral-100 bg-white px-3 py-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <StatusBadge tone={eventTone(ev.eventType)} size="sm">{ev.eventType}</StatusBadge>
            <span className="text-xs text-neutral-400">{formatTime(ev.createdAt)}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
            {ev.mileageReading != null && (
              <span><span className="font-semibold text-charcoal">Mileage:</span> {ev.mileageReading.toLocaleString()} km</span>
            )}
            {ev.fuelLevel && <span><span className="font-semibold text-charcoal">Fuel:</span> {ev.fuelLevel}</span>}
            {ev.performedByName && <span><span className="font-semibold text-charcoal">By:</span> {ev.performedByName}</span>}
            {ev.voucherRef && <span className="text-primary-accessible"><span className="font-semibold">Voucher:</span> {ev.voucherRef}</span>}
          </div>
          {ev.notes && <p className="mt-1 text-xs text-neutral-500">{ev.notes}</p>}
        </li>
      ))}
    </ol>
  );
}
