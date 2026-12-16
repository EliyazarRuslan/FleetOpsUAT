'use client';

import { fmtNumber } from '@/lib/format/number';
import { fmtDateTime } from '@/lib/format/date';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import { MediaThumb } from '@/components/ui/MediaThumb';
import { TD, TH } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { comparisonText, DAMAGE_LABEL, energyText, MARK_STATUS_LABEL, ROLE_LABEL, VIEW_LABEL } from '../_lib/format';
import type { CheckMark, CheckPhoto, CheckSignature, VehicleCheckDetail } from '../_lib/types';

type Numbers = ReadonlyMap<string, number>;

const STATUS_TONE = { NEW: 'warning', PRE_EXISTING: 'neutral', RESOLVED: 'success' } as const;

export function MarksTable({ marks, numbers }: { marks: readonly CheckMark[]; numbers: Numbers }) {
  if (marks.length === 0) return <EmptyState compact bare title="No damage marked" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-[var(--color-muted-bg)]">
          <tr>{['No.', 'Where', 'Damage', 'Severity', 'Status', 'Note'].map((c) => <th key={c} scope="col" className={TH}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {marks.map((m) => (
            <tr key={m.id} className="border-t border-[var(--color-warm-border)]">
              <td className={cn(TD, 'tabular-nums font-semibold text-ink')}>{numbers.get(m.id)}</td>
              <td className={cn(TD, 'text-neutral-600')}>{VIEW_LABEL[m.view]}{m.zone ? ` · ${m.zone}` : ''}</td>
              <td className={TD}>{DAMAGE_LABEL[m.damageType] ?? m.damageType}</td>
              <td className={TD}>
                <StatusBadge tone={m.severity === 'MAJOR' ? 'danger' : 'warning'} size="sm">{m.severity === 'MAJOR' ? 'Major' : 'Minor'}</StatusBadge>
              </td>
              <td className={TD}>
                <StatusBadge tone={STATUS_TONE[m.status] ?? 'neutral'} size="sm">{MARK_STATUS_LABEL[m.status] ?? m.status}</StatusBadge>
              </td>
              <td className={cn(TD, 'max-w-[14rem] text-neutral-600')}>{m.note || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function photoCaption(p: CheckPhoto, numbers: Numbers): string {
  if (p.markId && numbers.has(p.markId)) return `Mark ${numbers.get(p.markId)}`;
  if (p.kind === 'WALKAROUND') return p.angle ? `Walk-around · ${p.angle}` : 'Walk-around';
  return p.kind === 'DASHBOARD' ? 'Dashboard' : 'Photo';
}

interface PhotoGridProps {
  photos: readonly CheckPhoto[];
  numbers: Numbers;
  /** Caption override (the damage assessment labels walk-around angles). */
  captionOf?: (p: CheckPhoto, numbers: Numbers) => string;
}

export function PhotoGrid({ photos, numbers, captionOf = photoCaption }: PhotoGridProps) {
  if (photos.length === 0) return <EmptyState compact bare title="No photos" />;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {photos.map((p) => {
        const caption = captionOf(p, numbers);
        return (
          <li key={p.id} className="flex flex-col gap-1">
            {/* flat-allow: photo thumbnail keeps its frame */}
            <a href={p.url} target="_blank" rel="noopener noreferrer" className="dashboard-touch interactive block aspect-[4/3] overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
              <MediaThumb url={p.url} alt={`${caption} (stamped)`} />
            </a>
            <span className="flex items-center justify-between gap-2 text-xs text-neutral-600">
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{caption}</span>
                {p.takenAt && (
                  <time dateTime={p.takenAt} title="Server time when the photo reached FleetOps (evidence time)" className="tabular-nums text-neutral-500">
                    Taken {fmtDateTime(p.takenAt)}
                  </time>
                )}
              </span>
              {p.originalHref && (
                <a href={p.originalHref} className="dashboard-touch touch-link interactive shrink-0 rounded-sm font-medium text-[var(--color-primary-accessible)] hover:underline">
                  Original
                </a>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-sm font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}

const km = (v: number | null) => (v == null ? '—' : `${fmtNumber(v)} km`);

export function ReadingsPanel({ detail, onOpenCheck }: { detail: VehicleCheckDetail; onOpenCheck: (id: string) => void }) {
  const { readings, baseline, compare } = detail;
  const delta = comparisonText(compare);
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Reading label="Odometer" value={km(readings.odometerKm)} />
        <Reading label="Energy" value={energyText(readings)} />
        <Reading label={baseline ? `At ${ROLE_LABEL[baseline.role].toLowerCase()}` : 'Baseline'} value={baseline ? `${km(baseline.odometerKm)} · ${energyText(baseline)}` : 'None'} />
        <Reading label="Change" value={compare.odometerWentBackwards ? 'Odometer went backwards' : delta ?? '—'} />
      </dl>
      {baseline && (
        <button type="button" onClick={() => onOpenCheck(baseline.id)} className="interactive self-start rounded-sm text-sm font-medium text-[var(--color-primary-accessible)] hover:underline">
          View baseline {ROLE_LABEL[baseline.role].toLowerCase()}
        </button>
      )}
    </div>
  );
}

export function Signatures({ signatures }: { signatures: readonly CheckSignature[] }) {
  if (signatures.length === 0) return <p className="text-sm text-neutral-500">No signatures yet.</p>;
  return (
    <ul className="flex flex-col gap-1">
      {signatures.map((s) => (
        <li key={s.slotKey} className="flex items-center justify-between gap-3 text-sm">
          <span className="font-medium text-ink">{s.name || 'Signed'}</span>
          <span className="text-xs tabular-nums text-neutral-500">{fmtDateTime(s.signedAt) || '—'}</span>
        </li>
      ))}
    </ul>
  );
}
