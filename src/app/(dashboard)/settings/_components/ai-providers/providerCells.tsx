'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { TEST_LABEL, TEST_TONE, TOOLS_TONE, testState } from './aiProviderTones';
import { PROVIDER_TYPE_LABEL, USAGE_TITLE, type AiProviderView } from './types';

/* Cell renderers shared by the Providers table and its stacked-card layout,
 * so both always show the same facts and wire the same actions. */

const SGT_FORMAT = new Intl.DateTimeFormat('en-SG', {
  timeZone: 'Asia/Singapore', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});

export function ProviderIdentity({ p }: { p: AiProviderView }) {
  const type = PROVIDER_TYPE_LABEL[p.type];
  return (
    <div className="min-w-0">
      <p className="truncate font-medium text-ink" title={p.name}>{p.name}</p>
      <p className="truncate text-2xs text-neutral-500" title={`${type} · ${p.endpoint}`}>{`${type} · ${p.endpointHost}`}</p>
    </div>
  );
}

export function ModelSummary({ p }: { p: AiProviderView }) {
  if (!p.displayAlias) {
    return <p className="truncate font-mono text-xs text-ink" title={p.modelId}>{p.modelId}</p>;
  }
  return (
    <div className="min-w-0">
      <p className="truncate text-ink" title={p.displayAlias}>{p.displayAlias}</p>
      <p className="truncate font-mono text-2xs text-neutral-500" title={p.modelId}>{p.modelId}</p>
    </div>
  );
}

export function KeyHint({ p }: { p: AiProviderView }) {
  return (
    <span className="font-mono text-xs" title={p.keyNeedsRotation ? 'Sealed with a previous master key' : undefined}>
      {p.keyHint}{p.keyNeedsRotation ? ' ↻' : ''}
    </span>
  );
}

/** Status pill, then the SGT date and time; the probe message folds open in place. */
export function LastTest({ p }: { p: AiProviderView }) {
  const state = testState(p);
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <StatusBadge tone={TEST_TONE[state]} size="sm">{TEST_LABEL[state]}</StatusBadge>
      {p.lastTestedAt && <span className="text-2xs text-neutral-500">{SGT_FORMAT.format(new Date(p.lastTestedAt))}</span>}
      {p.lastTestMessage && (
        <details className="max-w-full text-2xs text-neutral-500">
          <summary className="interactive cursor-pointer rounded-sm font-medium text-neutral-600 hover:text-ink">Details</summary>
          <p className="mt-1 break-words font-mono">{p.lastTestMessage}</p>
          {p.lastTestLatencyMs !== null && <p className="mt-0.5">{`Latency ${p.lastTestLatencyMs} ms`}</p>}
        </details>
      )}
    </div>
  );
}

export function ToolsFlag({ p }: { p: AiProviderView }) {
  const key = p.supportsTools ? 'yes' : 'no';
  return <StatusBadge tone={TOOLS_TONE[key]} size="sm">{p.supportsTools ? 'Yes' : 'No'}</StatusBadge>;
}

export function UsedBy({ p }: { p: AiProviderView }) {
  if (p.usedBy.length === 0) return <span className="text-xs text-neutral-500">—</span>;
  return (
    <ul className="flex flex-col gap-0.5 text-xs text-ink">
      {p.usedBy.map((u) => <li key={u}>{USAGE_TITLE[u]}</li>)}
    </ul>
  );
}

const ICON = {
  edit: 'M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z',
  retest: 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99',
  delete: 'M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0',
} as const;

function Icon({ d }: { d: string }) {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

export interface ProviderActionHandlers {
  onRetest: (p: AiProviderView) => void;
  onEdit: (p: AiProviderView) => void;
  onDelete: (p: AiProviderView) => void;
}

interface ProviderActionsProps extends ProviderActionHandlers {
  p: AiProviderView;
  retesting: boolean;
  canEdit: boolean;
  /** `icon`: dense table cell; `labelled`: touch-sized buttons with text (cards). */
  layout: 'icon' | 'labelled';
}

export function ProviderActions({ p, retesting, canEdit, layout, onRetest, onEdit, onDelete }: ProviderActionsProps) {
  const assigned = p.usedBy.length > 0;
  const reasonId = `ai-provider-${layout}-${p.id}-delete-reason`;
  const dense = layout === 'icon';
  const size = dense ? 'compact' : 'md';
  const shape = dense ? 'w-7 px-0' : '';
  const label = (text: string) => (dense ? undefined : text);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button size={size} variant="command" className={shape} icon={<Icon d={ICON.edit} />} disabled={!canEdit} onClick={() => onEdit(p)} aria-label={`Edit ${p.name}`} title={dense ? 'Edit' : undefined}>
        {label('Edit')}
      </Button>
      <Button size={size} variant="command" className={shape} icon={<Icon d={ICON.retest} />} loading={retesting} onClick={() => onRetest(p)} aria-label={`Retest ${p.name}`} title={dense ? 'Retest' : undefined}>
        {label('Retest')}
      </Button>
      <Button
        size={size}
        variant="danger"
        className={shape}
        icon={<Icon d={ICON.delete} />}
        disabled={assigned}
        onClick={() => onDelete(p)}
        aria-label={`Delete ${p.name}`}
        aria-describedby={assigned ? reasonId : undefined}
        title={dense ? 'Delete' : undefined}
      >
        {label('Delete')}
      </Button>
      {assigned && (
        <span id={reasonId} className="sr-only">
          Assigned to {p.usedBy.map((u) => USAGE_TITLE[u]).join(' and ')}. Reassign first.
        </span>
      )}
    </div>
  );
}
