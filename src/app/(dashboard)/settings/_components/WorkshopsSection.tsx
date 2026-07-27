'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';

interface Workshop {
  id: number;
  label: string;
  status: 'ACTIVE' | 'INACTIVE';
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

  return (
    <SettingsSection
      eyebrow="Operations"
      title="Workshops"
      description="Names suggested in the Workshop fields on the Add/Edit Job forms. Workshops are never deleted — set one INACTIVE to hide it from suggestions; jobs already saved with it keep their text."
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
                  <span className={`min-w-0 flex-1 truncate text-xs font-medium ${w.status === 'INACTIVE' ? 'text-neutral-400 line-through decoration-neutral-300' : 'text-charcoal'}`}>{w.label}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-label ${w.status === 'INACTIVE' ? 'bg-neutral-100 text-neutral-500' : 'bg-emerald-100 text-emerald-700'}`}>
                    {w.status === 'INACTIVE' ? 'Inactive' : 'Active'}
                  </span>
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
                    onClick={() => setStatus.mutate({ id: w.id, status: w.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE' })}
                    disabled={setStatus.isPending}
                    title={w.status === 'INACTIVE' ? `Reactivate ${w.label}` : `Deactivate ${w.label} — hides it from suggestions`}
                    aria-label={w.status === 'INACTIVE' ? `Reactivate ${w.label}` : `Deactivate ${w.label}`}
                    className={`interactive shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-label disabled:opacity-50 ${
                      w.status === 'INACTIVE'
                        ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                        : 'border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-charcoal'
                    }`}
                  >
                    {w.status === 'INACTIVE' ? 'Activate' : 'Deactivate'}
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
