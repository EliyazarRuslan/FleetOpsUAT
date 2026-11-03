'use client';

import { useId, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { UseTableViewsResult } from '@/hooks/useTableViews';
import type { DirtyReason } from '@/lib/tableViews/types';
import type { ViewSort } from '@/lib/tableViews/schema';
import ColumnsPanel from './ColumnsPanel';
import ViewActions from './ViewActions';
import DefaultSortControl from './DefaultSortControl';

const REASON_LABEL: Record<DirtyReason, string> = {
  columns: 'columns',
  order: 'column order',
  widths: 'widths',
  sort: 'sort',
  filters: 'filters',
};

interface TableViewManagerProps {
  views: UseTableViewsResult;
  /** Table name for the dialog heading, e.g. "CCE Fleet Listing". */
  label: string;
  /** Picker only (no columns section) — for card layouts. */
  compact?: boolean;
  /** Tables whose header sort is per panel set the view's default sort here. */
  defaultSort?: { value: ViewSort; onChange: (next: ViewSort) => void };
}

function statusText(views: UseTableViewsResult): string {
  if (views.saving) return 'Saving…';
  if (views.error) return views.error;
  if (views.status === 'loading') return 'Loading saved views…';
  if (views.status === 'readonly') return 'Saved views were created by a newer version. Refresh the page to manage them.';
  if (views.status === 'error') return 'Saved views could not be loaded. The standard layout is shown.';
  if (views.isDirty) return `Unsaved changes: ${views.dirtyReasons.map((r) => REASON_LABEL[r]).join(', ')}`;
  return views.activeView ? 'Saved' : 'Standard layout';
}

/** Views picker, explicit save actions and column manager for one table. */
export default function TableViewManager({ views, label, compact = false, defaultSort }: TableViewManagerProps) {
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [pendingSelect, setPendingSelect] = useState<string | null | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const standardRadio = useRef<HTMLInputElement>(null);
  const current = views.activeView?.name ?? 'Standard';
  const options = [{ id: null as string | null, name: 'Standard' }, ...views.views.map((v) => ({ id: v.id as string | null, name: v.name }))];
  const activeId = views.activeView?.id ?? null;

  const apply = (id: string | null) => (id === null ? views.resetToStandard() : views.selectView(id));
  const choose = (id: string | null) => {
    if (id === activeId && !views.isDirty) return;
    if (views.isDirty) setPendingSelect(id);
    else apply(id);
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="max-w-full"
      >
        <span className="truncate">Views: {current}</span>
        {views.isDirty && (
          <>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--color-primary)]" />
            <span className="sr-only">, unsaved changes</span>
          </>
        )}
      </Button>

      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        variant="drawer-right"
        ariaLabelledBy={headingId}
        header={(
          <div>
            <p className="text-3xs font-bold uppercase tracking-eyebrow text-neutral-500">Table views</p>
            <h2 id={headingId} className="text-base font-semibold text-ink">{label}</h2>
          </div>
        )}
      >
        <div className="space-y-6 px-6 py-5">
          <p role="status" aria-live="polite" className={`text-sm ${views.error ? 'text-[var(--status-danger-fg)]' : 'text-neutral-500'}`}>
            {statusText(views)}
          </p>

          {views.notices.length > 0 && (
            <div className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-sm text-[var(--status-warning-fg)]">
              <ul className="space-y-1">{views.notices.map((n) => <li key={n}>{n}</li>)}</ul>
              <button type="button" onClick={views.dismissNotices} className="interactive mt-1 text-xs font-semibold underline underline-offset-2">Dismiss</button>
            </div>
          )}

          <fieldset>
            <legend className="label-th mb-2">Saved views</legend>
            <div className="divide-y divide-[var(--color-warm-border)] rounded-lg border border-warm-border">
              {options.map((o) => (
                <label key={o.id ?? 'standard'} className="interactive flex min-h-11 cursor-pointer items-center gap-3 px-3 text-sm text-ink hover:bg-muted-bg">
                  <input
                    ref={o.id === null ? standardRadio : undefined}
                    type="radio"
                    name={`${headingId}-view`}
                    checked={o.id === activeId}
                    onChange={() => choose(o.id)}
                    disabled={views.status === 'loading'}
                    className="size-4 accent-[var(--color-primary)]"
                  />
                  <span className="min-w-0 flex-1 truncate">{o.name}</span>
                  {o.id === activeId && views.isDirty && <span className="text-xs text-neutral-500">Modified</span>}
                </label>
              ))}
            </div>
          </fieldset>

          <ViewActions views={views} onRequestDelete={() => setConfirmDelete(true)} onRequestReset={() => choose(null)} />

          {defaultSort && (
            <DefaultSortControl columns={views.sortableColumns} value={defaultSort.value} onChange={defaultSort.onChange} />
          )}

          {!compact && (
            <section aria-labelledby={`${headingId}-cols`} className="hidden md:block">
              <h3 id={`${headingId}-cols`} className="label-th mb-2">Columns</h3>
              <ColumnsPanel columns={views.managerColumns} onToggle={views.setColumnVisible} onMove={views.moveColumn} />
              <p className="mt-2 text-xs text-neutral-500">Drag a column edge in the table to resize it, or focus the edge and use the arrow keys.</p>
            </section>
          )}
        </div>
      </Dialog>

      <ConfirmDialog
        open={pendingSelect !== undefined}
        onClose={() => setPendingSelect(undefined)}
        onConfirm={() => { if (pendingSelect !== undefined) apply(pendingSelect); setPendingSelect(undefined); }}
        variant="warning"
        title={`Discard unsaved changes to ${current}?`}
        description="Switching views replaces the current columns, sort and filters."
        confirmLabel="Discard and switch"
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const target = views.activeView;
          setConfirmDelete(false);
          if (target && await views.deleteView(target.id)) {
            // The Delete button is gone with the view; after the confirm
            // dialog restores focus, move it to the Standard choice.
            setTimeout(() => standardRadio.current?.focus(), 0);
          }
        }}
        variant="danger"
        title={`Delete "${views.activeView?.name ?? ''}"?`}
        description="The saved view is removed for your account. The table keeps its current layout."
        confirmLabel="Delete view"
      />
    </>
  );
}
