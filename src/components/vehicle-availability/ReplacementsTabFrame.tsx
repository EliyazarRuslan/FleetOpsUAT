'use client';

import type { ReactNode } from 'react';
import QueryState, { type QueryEmpty, type QueryLike } from '@/components/ui/QueryState';

export interface ReplacementsTabFrameProps {
  /** KPI strip above the toolbar. */
  stats?: ReactNode;
  /** The universal plate search (shared by every tab). */
  search?: ReactNode;
  /** This tab's filters (status, category, toggles). */
  filters?: ReactNode;
  /** Live result line, e.g. "12 vehicles". */
  summary?: ReactNode;
  /** Tab actions, e.g. "+ New vehicle". */
  actions?: ReactNode;
  /** Export slot — the tab's "Export (.xlsx)". */
  exportAction?: ReactNode;
  /** Secondary tools under the toolbar row (history, custody…). */
  tools?: ReactNode;
  /** Tools on the table card's header (create category, collapse all). */
  tableTools?: ReactNode;
  /** The tab's list query — drives loading / error / empty. */
  query: QueryLike;
  /** Plural noun for loading / error copy. */
  what?: string;
  isEmpty: boolean;
  empty: QueryEmpty;
  /** Custom loading placeholder (defaults to SkeletonList). */
  skeleton?: ReactNode;
  /** Pager under the table. */
  pager?: ReactNode;
  /** Dialogs and the save bar — rendered once, outside the card. */
  overlays?: ReactNode;
  /** The table / board. */
  children: ReactNode;
}

/**
 * The one layout every Replacements tab uses: stats, then a toolbar card
 * (search · filters · result count · actions · export), then the list card
 * whose loading / error / empty states come from QueryState, then the pager.
 */
export default function ReplacementsTabFrame({
  stats, search, filters, summary, actions, exportAction, tools, tableTools,
  query, what = 'vehicles', isEmpty, empty, skeleton, pager, overlays, children,
}: ReplacementsTabFrameProps) {
  return (
    <div className="space-y-4">
      {overlays}
      {stats}
      <section aria-label="Search and filters" className="card space-y-3 p-3">
        {search}
        <div className="flex flex-wrap items-center gap-2">
          {filters}
          <span className="mr-auto text-xs text-neutral-500" aria-live="polite">{summary}</span>
          {actions}
          {exportAction}
        </div>
        {tools}
      </section>
      <div className="card overflow-hidden">
        {tableTools && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-b border-neutral-100 px-3 py-2">{tableTools}</div>
        )}
        <QueryState query={query} what={what} isEmpty={isEmpty} empty={empty} skeleton={skeleton} bare>
          {children}
        </QueryState>
        {pager}
      </div>
    </div>
  );
}
