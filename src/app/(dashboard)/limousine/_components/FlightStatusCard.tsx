'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { bestTime, type FlightEnd, type FlightStatus } from '@/lib/flightStatus';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

function statusTone(status: string | null, delayMin: number | null): Tone {
  const s = (status ?? '').toLowerCase();
  if (s === 'cancelled' || s === 'diverted') return 'danger';
  if (delayMin && delayMin >= 15) return 'warning';
  if (s === 'landed') return 'success';
  if (s === 'en-route' || s === 'active') return 'info';
  return 'neutral';
}

/** "3" → "T3"; "T3"/"JT" unchanged. */
export function terminalLabel(t: string | null): string | null {
  if (!t) return null;
  return /^\d+$/.test(t) ? `T${t}` : t.toUpperCase();
}

function End({ title, end, emphasis }: { title: string; end: FlightEnd; emphasis: boolean }) {
  const best = bestTime(end);
  const where = [end.airport, terminalLabel(end.terminal), end.gate ? `Gate ${end.gate}` : null].filter(Boolean).join(' · ');
  return (
    <div className={`rounded-lg p-2.5 ${emphasis ? 'bg-[var(--color-limousine-gold-wash-strong)] ring-1 ring-[var(--color-primary)]' : 'bg-neutral-50'}`}>
      <p className="label-th">{title}</p>
      <p className="mt-0.5 text-sm font-semibold text-charcoal">{where || '—'}</p>
      {best ? (
        <p className="text-sm text-charcoal">
          <span className="font-bold">{best.time}</span> <span className="text-neutral-600">{best.kind}</span>
        </p>
      ) : <p className="text-sm text-neutral-600">Time not published</p>}
      {end.scheduled && best?.kind !== 'Scheduled' && <p className="text-xs text-neutral-600">Scheduled {end.scheduled}</p>}
      {end.delayMin ? <p className="text-xs font-semibold text-[var(--color-warning)]">{end.delayMin} min late</p> : null}
    </div>
  );
}

/** Live flight status for an airport stop — arrival emphasised for a pickup,
 *  departure for a dropoff. Times are the airport's local time. */
export default function FlightStatusCard({ data, leg }: { data: FlightStatus; leg: 'PICKUP' | 'DROPOFF' }) {
  const keyEnd = leg === 'PICKUP' ? data.arrival : data.departure;
  const keyTime = bestTime(keyEnd);
  return (
    <div className="rounded-lg border border-[var(--color-warm-border)] bg-white p-3" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 flex-1 flex-nowrap items-baseline gap-x-1.5 overflow-x-auto whitespace-nowrap text-sm font-bold text-charcoal">
          <span>{data.flight}{data.airline ? <span className="font-normal text-neutral-600"> · {data.airline}</span> : null}</span>
          <span className="font-normal text-neutral-600">· {keyEnd.airport ?? 'Airport unavailable'}</span>
          <span className="font-normal text-neutral-600">· ETA {keyTime?.time ?? '—'}{keyTime ? ` (${keyTime.kind})` : ''}</span>
        </p>
        <StatusBadge tone={statusTone(data.status, keyEnd.delayMin)} size="sm" status={data.status ?? 'unknown'} />
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <End title="Departs" end={data.departure} emphasis={leg === 'DROPOFF'} />
        <End title="Arrives" end={data.arrival} emphasis={leg === 'PICKUP'} />
      </div>
      {leg === 'PICKUP' && data.baggage && <p className="mt-2 text-xs text-neutral-600">Baggage belt {data.baggage}</p>}
      <p className="mt-2 text-xs text-neutral-500"></p>
    </div>
  );
}
