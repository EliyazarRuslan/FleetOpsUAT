'use client';

import { cn } from '@/lib/utils';
import { fmtUpdated } from '@/lib/format/date';

export type LayerKey = 'bands' | 'incidents' | 'cameras' | 'fleet' | 'heatmap';

interface LayerTogglesProps {
  layers: Record<LayerKey, boolean>;
  onToggle: (key: LayerKey) => void;
  incidentsCount: number | undefined;
  fleetCount: number | undefined;
  isLoading: boolean;
  isError: boolean;
  datamallConfigured: boolean | undefined;
  dataUpdatedAt: number;
}

type FeedState = Pick<LayerTogglesProps, 'isLoading' | 'isError' | 'datamallConfigured' | 'dataUpdatedAt'>;

function feedStatus({ isLoading, isError, datamallConfigured, dataUpdatedAt }: FeedState): { label: string; cls: string } {
  if (isLoading) return { label: 'Loading…', cls: 'text-neutral-500' };
  if (isError) return { label: 'Feed error', cls: 'text-[var(--status-danger-fg)]' };
  if (datamallConfigured === false) {
    return { label: 'Cameras only · set LTA_DATAMALL_KEY for congestion', cls: 'text-[var(--status-warning-fg)]' };
  }
  return { label: fmtUpdated(dataUpdatedAt), cls: 'text-neutral-500' };
}

const withCount = (label: string, count: number | undefined) => (count === undefined ? label : `${label} · ${count}`);

/** Filled = layer on, outline = layer off. `aria-pressed` carries the same state for assistive tech. */
function LayerChip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1',
        on
          ? 'border-[var(--color-charcoal)] bg-inverse text-on-inverse hover:opacity-90'
          : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:border-neutral-400 hover:text-ink',
      )}
    >
      {on && (
        <svg className="size-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path d="M2.5 6.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {label}
    </button>
  );
}

/** Layer toggle chips plus the feed-status line, above the map. */
export function LayerToggles({ layers, onToggle, incidentsCount, fleetCount, ...feed }: LayerTogglesProps) {
  const status = feedStatus(feed);

  const buttons: [LayerKey, string][] = [
    ['bands', 'Congestion'],
    ['incidents', withCount('Incidents', incidentsCount)],
    ['cameras', 'Cameras'],
    ['fleet', withCount('Fleet', fleetCount)],
    ['heatmap', 'Heatmap'],
  ];

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--color-warm-border)] px-4 py-2.5">
      <h2 className="section-title">Live traffic</h2>
      <span className={cn('text-xs', status.cls)}>{status.label}</span>
      <fieldset className="ml-auto flex flex-wrap items-center gap-1.5">
        <legend className="sr-only">Map layers</legend>
        {buttons.map(([key, label]) => (
          <LayerChip key={key} on={layers[key]} label={label} onClick={() => onToggle(key)} />
        ))}
      </fieldset>
    </div>
  );
}
