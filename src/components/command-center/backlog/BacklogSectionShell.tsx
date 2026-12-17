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
  /** Heading style: 15px panel title (default) or the 16px section title of a standalone card. */
  titleClassName?: string;
  children?: ReactNode;
}

/** Light collapsible backlog section: thin divider, no dark band. */
export default function BacklogSectionShell({ id, title, subtitle, count, badges, collapsed, onToggle, empty, titleClassName = 'cc-panel-title', children }: BacklogSectionShellProps) {
  const panelId = `${id}-panel`;
  return (
    <section id={id} className="cc-lane scroll-mt-20">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive dashboard-touch cc-panel-head cc-lane-head w-full justify-between text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${collapsed ? '' : 'border-b border-[var(--color-warm-border)]'}`}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span aria-hidden="true" className="cc-chevron">
            <svg className={`size-3.5 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
            </svg>
          </span>
          <h2 className={titleClassName}>{title}</h2>
          {subtitle && <span className="cc-caption">{subtitle}</span>}
          {badges}
        </span>
        <span className="cc-caption shrink-0 tabular-nums">{count}</span>
      </button>
      {!collapsed && (
        <div id={panelId}>
          {empty ? <EmptyState compact bare title={empty} /> : children}
        </div>
      )}
    </section>
  );
}
