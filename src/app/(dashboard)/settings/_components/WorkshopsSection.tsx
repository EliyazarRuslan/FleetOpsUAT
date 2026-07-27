'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';

interface Workshop {
  id: number;
  label: string;
}

/** Admin-editable Workshop suggestion list for the Workshop fields on the
 *  Add/Edit Job forms (autosuggest datalist). */
export default function WorkshopsSection() {
  const queryClient = useQueryClient();
  const [newLabel, setNewLabel] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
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
    onSuccess: () => { setNewLabel(''); setError(''); invalidate(); },
    onError,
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
    onSuccess: () => { setEditingId(null); setError(''); invalidate(); },
    onError,
  });

  const deleteWorkshop = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/workshops/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to delete');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to delete');
      return json;
    },
    onSuccess: () => { setError(''); invalidate(); },
    onError,
  });

  return (
    <SettingsSection
      eyebrow="Operations"
      title="Workshops"
      description="Names suggested in the Workshop fields on the Add/Edit Job forms. Removing one doesn't change jobs already saved with it."
      toolbar={
        <form
          className="flex flex-wrap items-center gap-2 w-full"
          onSubmit={(e) => {
            e.preventDefault();
            if (newLabel.trim().length >= 2) addWorkshop.mutate(newLabel.trim());
          }}
        >
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="New workshop, e.g. VICOM (SIN MING)"
            aria-label="New workshop"
            className="h-9 sm:h-8 min-w-0 flex-1 sm:flex-none sm:w-64 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
          />
          <button
            type="submit"
            disabled={addWorkshop.isPending || newLabel.trim().length < 2}
            className="interactive inline-flex items-center gap-1 rounded-lg bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50"
          >
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Add
          </button>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            aria-label="Search workshops"
            className="h-9 sm:h-8 w-40 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
          />
          {error && <span className="text-xs text-red-600 basis-full sm:basis-auto">{error}</span>}
        </form>
      }
    >
      <div className="card p-0 overflow-hidden">
        <ul className="divide-y divide-neutral-100">
          {shown.length === 0 && (
            <li className="px-4 py-6 text-center text-xs italic text-neutral-400">
              {workshops.length === 0 ? 'No workshops yet — add one above.' : 'No workshops match your search.'}
            </li>
          )}
          {shown.map((w) => (
            <li key={w.id} className="flex items-center gap-2 px-4 py-2.5">
              {editingId === w.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (editLabel.trim().length >= 2) renameWorkshop.mutate({ id: w.id, label: editLabel.trim() });
                  }}
                >
                  <input
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    aria-label={`Rename ${w.label}`}
                    autoFocus
                    className="h-8 min-w-0 flex-1 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
                  />
                  <button type="submit" disabled={renameWorkshop.isPending} className="interactive rounded-lg bg-[var(--color-primary)] px-2.5 py-1 text-xs font-bold text-black disabled:opacity-50">Save</button>
                  <button type="button" onClick={() => setEditingId(null)} className="interactive rounded-lg border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600">Cancel</button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-charcoal">{w.label}</span>
                  <button
                    type="button"
                    onClick={() => { setEditingId(w.id); setEditLabel(w.label); }}
                    title={`Rename ${w.label}`}
                    aria-label={`Rename ${w.label}`}
                    className="interactive rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-charcoal"
                  >
                    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Remove "${w.label}" from the Workshop suggestions?`)) deleteWorkshop.mutate(w.id);
                    }}
                    title={`Delete ${w.label}`}
                    aria-label={`Delete ${w.label}`}
                    className="interactive rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                    </svg>
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </SettingsSection>
  );
}
