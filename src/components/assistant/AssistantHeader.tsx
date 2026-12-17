'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import type { KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { ASSISTANT_TABS, type AssistantTabConfig, type AssistantTabId } from './assistantTabs';
import { MinusIcon, SparkleIcon } from './AssistantIcons';

interface AssistantHeaderProps {
  titleId: string;
  tab: AssistantTabConfig;
  tabDomId: (id: AssistantTabId) => string;
  panelDomId: (id: AssistantTabId) => string;
  canClear: boolean;
  onSelectTab: (id: AssistantTabId) => void;
  onClear: () => void;
  onMinimize: () => void;
}

const PILL_TONE: Record<AssistantTabConfig['scope']['tone'], string> = {
  live: 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  none: 'border-warm-border bg-muted-bg text-neutral-500',
};

const PILL_TITLE: Record<AssistantTabConfig['scope']['tone'], string> = {
  live: 'Answers from live FleetOps data',
  none: 'This tab cannot see FleetOps data',
};

function ScopePill({ scope }: { scope: AssistantTabConfig['scope'] }) {
  return (
    <span
      title={PILL_TITLE[scope.tone]}
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-sm border px-2 py-0.5 text-2xs font-medium', PILL_TONE[scope.tone])}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {scope.label}
    </span>
  );
}

const NEXT_KEY: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_i, n) => n - 1,
};

function ModeTabs({ active, tabDomId, panelDomId, onSelect }: {
  active: AssistantTabId;
  tabDomId: AssistantHeaderProps['tabDomId'];
  panelDomId: AssistantHeaderProps['panelDomId'];
  onSelect: (id: AssistantTabId) => void;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = NEXT_KEY[e.key];
    if (!next) return;
    e.preventDefault();
    const target = ASSISTANT_TABS[next(index, ASSISTANT_TABS.length)];
    onSelect(target.id);
    document.getElementById(tabDomId(target.id))?.focus();
  };

  return (
    <div role="tablist" aria-label="Assistant mode" className="flex gap-5 px-4">
      {ASSISTANT_TABS.map((t, index) => {
        const selected = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabDomId(t.id)}
            aria-selected={selected}
            aria-controls={selected ? panelDomId(t.id) : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(t.id)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              'interactive dashboard-touch -mb-px min-h-9 border-b-2 px-0 text-sm transition-colors',
              selected
                ? 'border-[var(--color-primary)] font-semibold text-ink'
                : 'border-transparent font-medium text-neutral-500 hover:text-ink',
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** Title row (sparkle tile, name, scope pill, Clear, minimize) above the mode tabs. */
export default function AssistantHeader({
  titleId, tab, tabDomId, panelDomId, canClear, onSelectTab, onClear, onMinimize,
}: AssistantHeaderProps) {
  return (
    <header className="shrink-0 border-b border-warm-border bg-surface-raised">
      <div className="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-100 text-primary-accessible">
            <SparkleIcon />
          </span>
          <h2 id={titleId} className="truncate text-sm font-semibold text-ink">FleetOps Assistant</h2>
          <ScopePill scope={tab.scope} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onClear}
            disabled={!canClear}
            aria-label={`Clear ${tab.label} conversation`}
            title="Clear this tab's conversation"
            className={cn('interactive touch-hit rounded-md px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-muted-bg hover:text-ink', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onMinimize}
            aria-label="Minimize assistant"
            title="Minimize"
            className="interactive touch-hit inline-flex size-9 items-center justify-center rounded-md text-neutral-600 hover:bg-muted-bg hover:text-ink"
          >
            <MinusIcon />
          </button>
        </div>
      </div>
      <ModeTabs active={tab.id} tabDomId={tabDomId} panelDomId={panelDomId} onSelect={onSelectTab} />
    </header>
  );
}
