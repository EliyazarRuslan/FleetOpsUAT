'use client';

import type { ReactNode } from 'react';
import EmptyState from '@/components/ui/EmptyState';

interface BacklogSectionShellProps {
  /** Section id (KPI jump target); the panel id derives from it. */
  id: string;
  title: string;
  subtitle?: string;
  count: ReactNode;
  /** Extra header chips (e.g. "3 critical"). */
  badges?: ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  /** Compact empty-state line, shown instead of `children` when set. */
  empty?: string | null;
  children?: ReactNode;
}

/** Light collapsible backlog section: thin divider, no dark band. */
export default function BacklogSectionShell({ id, title, subtitle, count, badges, collapsed, onToggle, empty, children }: BacklogSectionShellProps) {
  const panelId = `${id}-panel`;
  return (
    <section id={id} className="card scroll-mt-20">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive flex w-full items-center justify-between gap-3 rounded-md px-4 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal ${collapsed ? '' : 'rounded-b-none border-b border-[var(--color-warm-border)]'}`}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <svg className={`size-4 shrink-0 text-neutral-500 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h2 className="section-title">{title}</h2>
          {subtitle && <span className="text-sm text-neutral-500">{subtitle}</span>}
          {badges}
        </span>
        <span className="shrink-0 text-sm tabular-nums text-neutral-500">{count}</span>
      </button>
      {!collapsed && (
        <div id={panelId}>
          {empty ? <EmptyState compact bare title={empty} /> : children}
        </div>
      )}
    </section>
  );
}
