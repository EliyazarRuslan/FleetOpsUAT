'use client';

import { useQuery } from '@tanstack/react-query';
import { formatKm } from '@/lib/mileage';
import { thumbUrl } from '@/lib/media/thumbUrl';
import { fmtDateTime } from '@/lib/format/date';
import { formatEnergy, isStalePhoto, replacementUsage, type ReadingView } from '@/lib/vehicleReadings';

const POINT_LABEL: Record<ReadingView['checkpoint'], string> = {
  START: 'Start',
  COLLECTED: 'Collected',
  HANDOVER: 'Handover',
  RETURN: 'Return',
};

function ReadingRow({ r }: { r: ReadingView }) {
  const stale = isStalePhoto(r.photoTakenAt, r.capturedAt);
  const who = r.role === 'USER' ? 'Customer vehicle' : 'Replacement';
  // Per-visit checks (Start for either vehicle, customer Collected) carry their visit number.
  const point = `${POINT_LABEL[r.checkpoint]}${r.visitSeq ? ` · visit ${String(r.visitSeq).padStart(2, '0')}` : ''}`;
  return (
    <li className="flex items-center gap-3 border-t border-[var(--color-warm-border)] py-2 first:border-t-0">
      {r.photoUrl ? (
        <a
          href={r.photoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="interactive block size-12 shrink-0 overflow-hidden rounded-md border border-[var(--color-warm-border)]"
          aria-label={`Dashboard photo — ${who} ${point}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- /uploads/ served by the app, arbitrary size; next/image would need every upload host configured */}
          <img src={thumbUrl(r.photoUrl, 160)} alt="" width={48} height={48} loading="lazy" className="size-full object-cover" />
        </a>
      ) : (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-md border border-dashed border-neutral-300 text-center text-xs leading-tight text-neutral-400">
          Photo pending
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-ink">
          {who} <span className="font-normal text-neutral-500">· {point}</span>
          {r.vehicleNo && <span className="ml-1 tabular-nums text-xs text-neutral-500">{r.vehicleNo}</span>}
        </p>
        <p className="tabular-nums text-xs text-ink">
          {formatKm(r.odometer)} km <span className="text-neutral-300">·</span>{' '}
          {r.energy === 'EV' ? 'Battery ' : 'Fuel '}
          {formatEnergy(r)}
        </p>
        <p className="text-xs text-neutral-500">
          {[r.capturedBy, fmtDateTime(r.capturedAt)].filter(Boolean).join(' · ')}
          {stale && (
            <span className="ml-1.5 rounded-sm bg-[var(--color-warning)]/10 px-1 py-px font-bold text-[var(--status-warning-fg)]">
              Old photo
            </span>
          )}
        </p>
      </div>
    </li>
  );
}

/**
 * Dashboard checks filed from mobile for this job — mileage, fuel / battery
 * and the dashboard photo for the customer vehicle (each visit Start) and the
 * replacement (Start when the CCR is with it, handover, return), with the replacement's km driven and fuel
 * used once it is back. Read-only.
 */
export default function VehicleReadingsPanel({ jobId }: { jobId: string }) {
  const { data, isLoading, isError } = useQuery<{ success: boolean; data: ReadingView[] }>({
    queryKey: ['detailing-readings', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/readings?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error('Failed to load readings');
      return res.json();
    },
    staleTime: 30_000,
  });
  const readings = data?.data ?? [];
  const usage = replacementUsage(readings);

  return (
    <div>
      <span className="field-label text-xs font-semibold text-neutral-400">Dashboard checks</span>
      <div className="mt-1.5 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-3 py-1">
        {isLoading && <p className="py-2 text-xs text-neutral-400">Loading…</p>}
        {isError && <p className="py-2 text-xs text-[var(--status-danger-fg)]">Could not load dashboard checks.</p>}
        {!isLoading && !isError && readings.length === 0 && (
          <p className="py-2 text-xs text-neutral-400">No dashboard checks filed yet.</p>
        )}
        {readings.length > 0 && (
          <ul>
            {readings.map((r) => (
              <ReadingRow key={`${r.role}-${r.checkpoint}-${r.visitSeq ?? 0}-${r.capturedAt}`} r={r} />
            ))}
          </ul>
        )}
        {usage && (
          <p className="border-t border-[var(--color-warm-border)] py-2 text-xs font-semibold text-ink">
            Replacement on loan: {formatKm(usage.km)} km driven{usage.energy ? ` · ${usage.energy}` : ''}
          </p>
        )}
      </div>
    </div>
  );
}
