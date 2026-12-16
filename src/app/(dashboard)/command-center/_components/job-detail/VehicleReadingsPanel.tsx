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

const TH = 'whitespace-nowrap py-2 pr-3 text-left font-semibold';
const TD = 'py-2 pr-3 align-top';

function PhotoCell({ r, who, point }: { r: ReadingView; who: string; point: string }) {
  if (!r.photoUrl && !r.photoTakenAt) return <span className="text-neutral-500">No photo — from vehicle marking</span>;
  if (!r.photoUrl) return <span className="font-medium text-[var(--status-warning-fg)]">Photo pending</span>;
  return (
    <a
      href={r.photoUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="dashboard-touch interactive block size-9 overflow-hidden rounded-md border border-[var(--color-warm-border)]" /* flat-allow: photo thumbnail keeps its frame */
      aria-label={`Dashboard photo — ${who} ${point}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- /uploads/ served by the app, arbitrary size; next/image would need every upload host configured */}
      <img src={thumbUrl(r.photoUrl, 160)} alt="" width={36} height={36} loading="lazy" className="size-full object-cover" />
    </a>
  );
}

function ReadingRow({ r }: { r: ReadingView }) {
  const stale = isStalePhoto(r.photoTakenAt, r.capturedAt);
  const who = r.role === 'USER' ? 'Customer vehicle' : 'Replacement';
  // Per-visit checks (Start for either vehicle, customer Collected) carry their visit number.
  const point = `${POINT_LABEL[r.checkpoint]}${r.visitSeq ? ` · visit ${String(r.visitSeq).padStart(2, '0')}` : ''}`;
  return (
    <tr className="border-t border-[var(--color-warm-border)]">
      <td className={TD}>
        <span className="block font-medium text-ink">{who}</span>
        <span className="block text-neutral-500">
          {point}
          {r.vehicleNo && <span className="tabular-nums"> · {r.vehicleNo}</span>}
        </span>
      </td>
      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-ink`}>{formatKm(r.odometer)} km</td>
      <td className={`${TD} whitespace-nowrap tabular-nums text-neutral-700`}>
        {r.energy === 'EV' ? 'Battery ' : 'Fuel '}
        {formatEnergy(r)}
      </td>
      <td className={TD}><PhotoCell r={r} who={who} point={point} /></td>
      <td className={`${TD} text-neutral-700`}>
        {[r.capturedBy, fmtDateTime(r.capturedAt)].filter(Boolean).join(' · ')}
        {stale && (
          <span className="ml-1.5 inline-flex rounded-full bg-[var(--status-warning-bg)] px-2 text-xs font-medium text-[var(--status-warning-fg)]">
            Old photo
          </span>
        )}
      </td>
    </tr>
  );
}

/**
 * Dashboard checks filed from mobile for this job — mileage, fuel / battery
 * and the dashboard photo for the customer vehicle (each visit Start) and the
 * replacement (Start when the CCR is with it, handover, return), with the replacement's km driven and fuel
 * used once it is back. Read-only; a small table with a neutral header.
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
      <span className="label-th block">Dashboard checks</span>
      <div className="mt-1.5 overflow-hidden border-y border-[var(--color-warm-border)] bg-surface-raised">
        {isLoading && <p className="py-2 text-sm text-neutral-500">Loading…</p>}
        {isError && <p className="py-2 text-sm text-[var(--status-danger-fg)]">Could not load dashboard checks.</p>}
        {!isLoading && !isError && readings.length === 0 && (
          <p className="py-2 text-sm text-neutral-500">No dashboard checks filed yet.</p>
        )}
        {readings.length > 0 && (
          <div className="overflow-x-auto">
            <table className="flat-tinted-table w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--color-muted-bg)] text-neutral-700">
                  <th className={TH}>Reading</th>
                  <th className={`${TH} text-right`}>Mileage</th>
                  <th className={TH}>Fuel / battery</th>
                  <th className={TH}>Photo</th>
                  <th className={TH}>Taken</th>
                </tr>
              </thead>
              <tbody>
                {readings.map((r) => (
                  <ReadingRow key={`${r.role}-${r.checkpoint}-${r.visitSeq ?? 0}-${r.capturedAt}`} r={r} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {usage && (
          <p className="border-t border-[var(--color-warm-border)] py-2 text-sm font-semibold text-ink">
            Replacement on loan: {formatKm(usage.km)} km driven{usage.energy ? ` · ${usage.energy}` : ''}
          </p>
        )}
      </div>
    </div>
  );
}
