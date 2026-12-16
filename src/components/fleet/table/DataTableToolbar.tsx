'use client';

import { useId, useState, type ReactNode } from 'react';
import SearchInput from '@/components/ui/SearchInput';
import ExportButton, { type ExportButtonItem } from '@/components/ui/ExportButton';
import ColumnsPanel from './ColumnsPanel';

export interface ToolbarSearch {
  value: string;
  onChange: (text: string) => void;
  onClear: () => void;
  placeholder: string;
  /** Accessible name, e.g. "Search OBU records". */
  label: string;
}

export interface ToolbarColumns {
  columns: ReadonlyArray<{ key: string; label: string }>;
  hidden: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onReset: () => void;
}

interface DataTableToolbarProps {
  search: ToolbarSearch;
  /** Filter controls (Selects, toggles) between the search and the count. */
  filters?: ReactNode;
  /** "1,234 vehicles" — already pluralised. */
  count?: string;
  saving?: boolean;
  exportItem?: ExportButtonItem;
  /** Rows the export would contain; 0 disables it. */
  exportRows?: number;
  /** Rows in the current server page, when the list is paged. */
  loadedCount?: number;
  columns?: ToolbarColumns;
  /** Saved-views control (TableViewManager) beside Columns, when the table has views. */
  views?: ReactNode;
  /** Primary action(s), e.g. "+ New vehicle". */
  actions?: ReactNode;
}

const COLUMNS_BUTTON =
  // flat-allow: button
  'interactive inline-flex min-h-8 items-center gap-1 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-xs font-medium text-ink hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink';

/** Shared toolbar of every Fleet data tab: search · filters · count · columns · export · actions. */
export default function DataTableToolbar({ search, filters, count, saving, exportItem, exportRows, loadedCount, columns, views, actions }: DataTableToolbarProps) {
  const panelId = useId();
  const [showColumns, setShowColumns] = useState(false);
  const hiddenCount = columns?.hidden.size ?? 0;
  return (
    <>
      <div className="flat-toolbar">
        <div data-toolbar className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchInput
            aria-label={search.label}
            placeholder={search.placeholder}
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            onClear={search.onClear}
            className="sm:min-w-44 sm:max-w-xs sm:flex-1"
          />
          {filters}
          <span className="whitespace-nowrap text-xs tabular-nums text-neutral-500 sm:ml-auto" aria-live="polite">
            {count}
            {saving && <span className="ml-2 text-[var(--status-warning-fg)]">Saving…</span>}
          </span>
          {columns && (
            <button type="button" className={`${COLUMNS_BUTTON} hidden md:inline-flex`} aria-expanded={showColumns} aria-controls={panelId} onClick={() => setShowColumns((v) => !v)}>
              Columns{hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ''}
            </button>
          )}
          {views && <span className="hidden md:inline-flex">{views}</span>}
          {exportItem && <ExportButton items={[exportItem]} rowCount={exportRows} loadedCount={loadedCount} totalCount={exportRows} />}
          {actions}
        </div>
      </div>
      {columns && showColumns && <ColumnsPanel id={panelId} {...columns} />}
    </>
  );
}
