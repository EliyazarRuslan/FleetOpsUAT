'use client';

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

/** Layer toggle buttons plus the feed-status line, above the map. */
export function LayerToggles({
  layers,
  onToggle,
  incidentsCount,
  fleetCount,
  isLoading,
  isError,
  datamallConfigured,
  dataUpdatedAt,
}: LayerTogglesProps) {
  const statusLabel = isLoading
    ? 'Loading…'
    : isError
      ? 'Feed error'
      : datamallConfigured === false
        ? 'Cameras only · set LTA_DATAMALL_KEY for congestion'
        : `Updated ${new Date(dataUpdatedAt).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' })}`;

  const statusColorCls = isError
    ? 'text-[var(--status-danger-fg)]'
    : datamallConfigured === false
      ? 'text-[var(--status-warning-fg)]'
      : 'text-neutral-400';

  const buttons: [LayerKey, string][] = [
    ['bands', 'Congestion'],
    ['incidents', `Incidents${incidentsCount !== undefined ? ` · ${incidentsCount}` : ''}`],
    ['cameras', 'Cameras'],
    ['fleet', `Fleet${fleetCount !== undefined ? ` · ${fleetCount}` : ''}`],
    ['heatmap', 'Heatmap'],
  ];

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 px-4 py-2.5">
      <p className="label-section text-neutral-500">Live Traffic · Singapore</p>
      <div className="ml-auto flex items-center gap-1.5">
        {buttons.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onToggle(key)}
            aria-pressed={layers[key]}
            className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
              layers[key]
                ? 'bg-inverse text-on-inverse'
                : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200'
            }`}
          >
            {label}
          </button>
        ))}
        <span className={`ml-2 hidden text-3xs uppercase tracking-wider sm:inline ${statusColorCls}`}>
          {statusLabel}
        </span>
      </div>
    </div>
  );
}
