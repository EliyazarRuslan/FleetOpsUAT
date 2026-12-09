'use client';

import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import { ADDITIONAL_TH as TH, AdditionalChargeEditRow, AdditionalChargeRow } from './AdditionalChargeRows';
import { useAdditionalChargeEditor, type AdditionalChargeScope } from './useAdditionalChargeEditor';

type Editor = ReturnType<typeof useAdditionalChargeEditor>;

/** Item · Charge · Description rows; the edited row (or the new one, last) inline. */
function AdditionalChargesRows({ editor }: { editor: Editor }) {
  const { rows, draft, draftValid, save } = editor;
  const editRow = (d: NonNullable<Editor['draft']>) => (
    <AdditionalChargeEditRow key={d.id ?? 'new'} draft={d} valid={draftValid} saving={save.isPending}
      onChange={editor.setDraft} onSave={() => save.mutate(d)} onCancel={editor.cancelEdit} />
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] border-collapse text-sm">
        <thead>
          <tr className="bg-[var(--color-cream)]">
            <th scope="col" className={TH}>Item</th>
            <th scope="col" className={`${TH} w-40`}>Charge</th>
            <th scope="col" className={TH}>Description</th>
            <th scope="col" className={`${TH} w-px`}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (draft?.id === row.id ? editRow(draft) : (
            <AdditionalChargeRow key={row.id} row={row} locked={Boolean(draft)} onEdit={() => editor.startEdit(row)} onDelete={() => editor.setRemoving(row)} />
          )))}
          {draft && !draft.id && editRow(draft)}
        </tbody>
      </table>
    </div>
  );
}

/** Loading / error / empty, else the rows. */
function AdditionalChargesBody({ editor, scope }: { editor: Editor; scope: AdditionalChargeScope }) {
  const { charges } = editor;
  if (charges.isLoading) return <p className="text-sm text-neutral-500">Loading additional charges...</p>;
  if (charges.isError) return <EmptyState bare tone="error" title="Could not load additional charges" description={charges.error.message} />;
  if (editor.rows.length === 0 && !editor.draft) {
    return <EmptyState bare title="No additional charges yet" description={scope === 'chauffeur' ? 'No chauffeur charges.' : 'Add a row to start.'} />;
  }
  return <AdditionalChargesRows editor={editor} />;
}

/** Additional charges: Item · Charge · Description. scope splits them by tab:
 *  'chauffeur' — the chauffeur rows (code CHAUFFEUR_…; Rates → Chauffeur, edit only);
 *  'other' — everything else (Rates → Disposal; rows can be added, edited, removed).
 *  A row the pricing reads (it has a code) can be edited but not removed. */
export default function AdditionalChargesTable({ scope = 'other' }: { scope?: AdditionalChargeScope }) {
  const editor = useAdditionalChargeEditor(scope);
  const { charges, removing, remove, error, message } = editor;
  const chauffeur = scope === 'chauffeur';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">{chauffeur ? 'Chauffeur additional charges' : 'Additional charges'}</h3>
          <p className="mt-0.5 text-xs text-neutral-500"></p>
        </div>
        {!chauffeur && <Button type="button" variant="outline" size="sm" disabled={Boolean(editor.draft) || charges.isLoading || charges.isError} onClick={editor.startAdd}>+ Add row</Button>}
      </div>
      {(message || error) && <p role="status" className={`text-xs ${error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{error?.message ?? message}</p>}

      <AdditionalChargesBody editor={editor} scope={scope} />

      <ConfirmDialog open={Boolean(removing)} onClose={() => editor.setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)} loading={remove.isPending} variant="danger"
        title={`Remove ${removing?.item ?? 'charge'}?`} description="The row is removed from Additional charges." confirmLabel="Remove" />
    </div>
  );
}
