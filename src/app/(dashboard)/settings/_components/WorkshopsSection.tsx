'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import NameDialog from './NameDialog';
import { nameDialogKey, type NameDialogTarget } from './nameDraft';

interface Workshop {
  id: number;
  label: string;
  status: 'ACTIVE' | 'INACTIVE';
}

/** One workshop: name, status, rename (opens the dialog) and activate / deactivate. */
function WorkshopRow({ workshop: w, onRename, onToggle, toggling }: {
  workshop: Workshop;
  onRename: () => void;
  onToggle: () => void;
  toggling: boolean;
}) {
  const inactive = w.status === 'INACTIVE';
  return (
    <li className="flex items-center gap-2 px-4 py-2.5">
      <span className={`min-w-0 flex-1 truncate text-xs font-medium ${inactive ? 'text-neutral-500 line-through decoration-neutral-300' : 'text-ink'}`}>{w.label}</span>
      <StatusBadge tone={inactive ? 'neutral' : 'success'} size="sm" className="shrink-0">
        {inactive ? 'Inactive' : 'Active'}
      </StatusBadge>
      <button
        type="button"
        onClick={onRename}
        title={`Rename ${w.label}`}
        aria-label={`Rename ${w.label}`}
        className="interactive touch-hit rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-ink"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onToggle}
        disabled={toggling}
        title={inactive ? `Reactivate ${w.label}` : `Deactivate ${w.label} — hides it from suggestions`}
        aria-label={inactive ? `Reactivate ${w.label}` : `Deactivate ${w.label}`}
        className={`interactive touch-hit shrink-0 rounded-md border px-2.5 py-1 text-3xs font-extrabold ${DISABLED_CONTROL} ${
          inactive
            ? 'border-[var(--status-success-border)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-bg)]'
            : 'border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-ink'
        }`}
      >
        {inactive ? 'Activate' : 'Deactivate'}
      </button>
    </li>
  );
}

/** Admin-editable Workshop suggestion list for the Workshop fields on the
 *  Add/Edit Job forms (autosuggest datalist). */
export default function WorkshopsSection() {
  const queryClient = useQueryClient();
  // One dialog for add and rename; `error` is for the row status toggle.
  const [dialog, setDialog] = useState<NameDialogTarget<Workshop>>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const { data } = useQuery<{ success: boolean; data: Workshop[] }>({
    queryKey: ['settings-workshops'],
    queryFn: async () => {
      const res = await fetch('/api/settings/workshops');
      if (!res.ok) throw new Error('Failed to load workshops');
      return res.json();
    },
  });
  const workshops = data?.data ?? [];
  const shown = search.trim()
    ? workshops.filter((w) => w.label.toLowerCase().includes(search.trim().toLowerCase()))
    : workshops;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['settings-workshops'] });
    queryClient.invalidateQueries({ queryKey: ['workshops'] });
  };
  const onError = (err: unknown) => setError(err instanceof Error ? err.message : 'Failed');

  const addWorkshop = useMutation({
    mutationFn: async (label: string) => {
      const res = await fetch('/api/settings/workshops', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to add');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to add');
      return json;
    },
    onSuccess: () => { setDialog(null); invalidate(); },
  });

  const renameWorkshop = useMutation({
    mutationFn: async ({ id, label }: { id: number; label: string }) => {
      const res = await fetch(`/api/settings/workshops/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to rename');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to rename');
      return json;
    },
    onSuccess: () => { setDialog(null); invalidate(); },
  });

  // No delete — records are never removed, only flipped ACTIVE/INACTIVE so
  // history stays intact and nothing is lost by accident.
  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: 'ACTIVE' | 'INACTIVE' }) => {
      const res = await fetch(`/api/settings/workshops/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to update status');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to update status');
      return json;
    },
    onSuccess: () => { setError(''); invalidate(); },
    onError,
  });

  const openDialog = (target: NonNullable<NameDialogTarget<Workshop>>) => {
    addWorkshop.reset();
    renameWorkshop.reset();
    setDialog(target);
  };
  const editing = dialog?.mode === 'edit' ? dialog.row : null;
  const saveMutation = editing ? renameWorkshop : addWorkshop;
  const submitName = (label: string) => {
    if (editing) renameWorkshop.mutate({ id: editing.id, label });
    else addWorkshop.mutate(label);
  };

  return (
    <SettingsSection
      eyebrow="Operations"
      title="Workshops"
      description="Names suggested in the Workshop fields on the Add/Edit Job forms. Workshops are never deleted — set one INACTIVE to hide it from suggestions; jobs already saved with it keep their text."
      toolbar={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => openDialog({ mode: 'add' })}
            icon={
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
            }
          >
            Add workshop
          </Button>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            aria-label="Search workshops"
            className="h-9 sm:h-8 w-40 rounded-md border border-neutral-200 px-3 text-xs focus:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
          {error && <span role="alert" className="text-xs text-[var(--status-danger-fg)] basis-full sm:basis-auto">{error}</span>}
        </div>
      }
    >
      <div className="card p-0 overflow-hidden">
        <ul className="divide-y divide-neutral-100">
          {shown.length === 0 && (
            <li className="px-4 py-6 text-center text-xs italic text-neutral-500">
              {workshops.length === 0 ? 'No workshops yet. Use “Add workshop” to create one.' : 'No workshops match your search.'}
            </li>
          )}
          {shown.map((w) => (
            <WorkshopRow
              key={w.id}
              workshop={w}
              onRename={() => openDialog({ mode: 'edit', row: w })}
              onToggle={() => setStatus.mutate({ id: w.id, status: w.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE' })}
              toggling={setStatus.isPending}
            />
          ))}
        </ul>
      </div>

      <NameDialog
        key={nameDialogKey(dialog)}
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={editing ? 'Rename workshop' : 'Add workshop'}
        description={editing ? 'Jobs already saved with the old name keep their text.' : 'Suggested in the Workshop fields on the Add/Edit Job forms.'}
        label="Workshop name"
        placeholder="e.g. VICOM (SIN MING)"
        initial={editing?.label ?? ''}
        minLength={2}
        primaryLabel={editing ? 'Save changes' : 'Add workshop'}
        saving={saveMutation.isPending}
        error={saveMutation.error?.message}
        onSubmit={submitName}
      />
    </SettingsSection>
  );
}
