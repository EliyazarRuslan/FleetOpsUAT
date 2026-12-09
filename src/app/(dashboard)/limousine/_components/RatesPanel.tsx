'use client';

import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import type { RateSet } from '@/lib/limousineRates';
import RatesMatrixTable from './RatesMatrixTable';
import { useRatesMatrix, type RatesMatrixEditor } from './useRatesMatrix';

export { RATE_TD, RATE_TH, RateInput } from './RateInput';

/** Cancel / Save while editing; else + Add vehicle model and Edit Charges. */
function RatesActions({ editor }: { editor: RatesMatrixEditor }) {
  const { changed, valid, save, adding } = editor;
  if (editor.editing) {
    return (
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={editor.stopEditing}>Cancel</Button>
        <Button type="button" disabled={!changed.length || !valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving...' : `Save changes${changed.length ? ` (${changed.length})` : ''}`}</Button>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <Button type="button" variant="outline" disabled={Boolean(adding)} onClick={editor.startAdding}>+ Add vehicle model</Button>
      {editor.rows.length > 0 && <Button type="button" variant="outline" disabled={Boolean(adding)} onClick={editor.startEditing}>Edit Charges</Button>}
    </div>
  );
}

function RatesBody({ editor }: { editor: RatesMatrixEditor }) {
  if (editor.loading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading rates...</p>;
  if (editor.loadError) return <EmptyState bare tone="error" title="Could not load rates" description={editor.loadError.message} />;
  if (editor.rows.length === 0 && !editor.adding) return <EmptyState bare title="No vehicle models yet" description="Add a vehicle model to begin." />;
  return <RatesMatrixTable editor={editor} />;
}

export default function RatesPanel({ title, set = 'standard' }: { title: string; set?: RateSet }) {
  const headingId = `lj-rates-heading-${set}`;
  const editor = useRatesMatrix(set);
  const { message, actionError, deleting, remove } = editor;

  return (
    <section className="border-b border-[var(--color-warm-border)]" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div>
          <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">{title}</h3>
        </div>
        {!editor.loading && !editor.loadError && <RatesActions editor={editor} />}
      </div>

      {(message || actionError) && (
        <p role="status" className={`px-5 pt-3 text-xs ${actionError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{actionError?.message ?? message}</p>
      )}

      <RatesBody editor={editor} />

      <ConfirmDialog open={Boolean(deleting)} onClose={() => editor.setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting)} loading={remove.isPending} variant="danger"
        title={`Delete ${deleting?.name ?? 'vehicle model'}?`}
        description={deleting?.optionId
          ? 'This removes the vehicle type and its rates; saved jobs are unchanged.'
          : 'This clears its rates only.'}
        confirmLabel="Delete" />
    </section>
  );
}
