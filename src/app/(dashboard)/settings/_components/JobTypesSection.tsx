'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import { tablistKeyDown } from '@/components/ui/tabs';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

interface JobType {
  id: number;
  label: string;
}

type JobTypeCategory = 'DETAILING' | 'RECOVERY';

const CATEGORY_TABS: { key: JobTypeCategory; label: string; hint: string }[] = [
  { key: 'DETAILING', label: 'Detailing', hint: 'Add/Edit Job forms on the planner' },
  { key: 'RECOVERY', label: 'Recovery', hint: 'Recovery/Breakdown job form' },
];

/** Admin-editable Job Type dropdown options. Two independent lists: the
 *  planner's Add/Edit forms use Detailing types, the Recovery/Breakdown
 *  flow uses Recovery types. */
export default function JobTypesSection() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<JobTypeCategory>('DETAILING');
  const [newLabel, setNewLabel] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<JobType | null>(null);
  const [error, setError] = useState('');

  const { data } = useQuery<{ success: boolean; data: JobType[] }>({
    queryKey: ['settings-job-types', category],
    queryFn: async () => {
      const res = await fetch(`/api/settings/job-types?category=${category}`);
      if (!res.ok) throw new Error('Failed to load job types');
      return res.json();
    },
  });
  const jobTypes = data?.data ?? [];
  const activeTab = CATEGORY_TABS.find((t) => t.key === category) ?? CATEGORY_TABS[0];

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['settings-job-types'] });
  const onError = (err: unknown) => setError(err instanceof Error ? err.message : 'Failed');

  function switchCategory(next: JobTypeCategory) {
    setCategory(next);
    setEditingId(null);
    setNewLabel('');
    setError('');
  }

  const addType = useMutation({
    mutationFn: async (label: string) => {
      const res = await fetch('/api/settings/job-types', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label, category }) });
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

  const renameType = useMutation({
    mutationFn: async ({ id, label }: { id: number; label: string }) => {
      const res = await fetch(`/api/settings/job-types/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) });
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

  const deleteType = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/job-types/${id}`, { method: 'DELETE' });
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
      title="Job Types"
      description="Two independent lists: Detailing types feed the planner's Add/Edit Job forms; Recovery types feed the Recovery/Breakdown form. Removing one doesn't change jobs already saved with it."
      toolbar={
        <form
          className="flex flex-wrap items-center gap-2 w-full"
          onSubmit={(e) => {
            e.preventDefault();
            if (newLabel.trim().length >= 2) addType.mutate(newLabel.trim());
          }}
        >
          <div role="tablist" aria-label="Job type list" className="flex rounded-lg border border-neutral-200 p-0.5">
            {CATEGORY_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={category === t.key}
                tabIndex={category === t.key ? 0 : -1}
                data-tab-id={t.key}
                onKeyDown={tablistKeyDown(CATEGORY_TABS.map((c) => c.key), category, switchCategory)}
                title={t.hint}
                onClick={() => switchCategory(t.key)}
                className={`interactive rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                  category === t.key
                    ? 'bg-[var(--color-charcoal)] text-white'
                    : 'text-neutral-500 hover:text-charcoal'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder={category === 'RECOVERY' ? 'New recovery job type, e.g. Winching' : 'New job type, e.g. Tyre Change'}
            aria-label="New job type"
            className="h-9 sm:h-8 min-w-0 flex-1 sm:flex-none sm:w-64 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={addType.isPending || newLabel.trim().length < 2}
            icon={
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
            }
          >
            Add
          </Button>
          {error && <span className="text-xs text-red-600 basis-full sm:basis-auto">{error}</span>}
        </form>
      }
    >
      <div className="card p-0 overflow-hidden">
        <ul className="divide-y divide-neutral-100">
          {jobTypes.length === 0 && (
            <li className="px-4 py-6 text-center text-xs italic text-neutral-400">
              No {activeTab.label.toLowerCase()} job types yet — add one above.
            </li>
          )}
          {jobTypes.map((t) => (
            <li key={t.id} className="flex items-center gap-2 px-4 py-2.5">
              {editingId === t.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (editLabel.trim().length >= 2) renameType.mutate({ id: t.id, label: editLabel.trim() });
                  }}
                >
                  <input
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    aria-label={`Rename ${t.label}`}
                    autoFocus
                    className="h-8 min-w-0 flex-1 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
                  />
                  <button type="submit" disabled={renameType.isPending} className="interactive rounded-lg bg-[var(--color-primary)] px-2.5 py-1 text-xs font-bold text-black disabled:opacity-50">Save</button>
                  <button type="button" onClick={() => setEditingId(null)} className="interactive rounded-lg border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600">Cancel</button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-charcoal">{t.label}</span>
                  <button
                    type="button"
                    onClick={() => { setEditingId(t.id); setEditLabel(t.label); }}
                    title={`Rename ${t.label}`}
                    aria-label={`Rename ${t.label}`}
                    className="interactive rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-charcoal"
                  >
                    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
                    </svg>
                  </button>
                  <Button
                    variant="danger"
                    size="compact"
                    onClick={() => setConfirmRemove(t)}
                    aria-label={`Remove ${t.label}`}
                  >
                    Remove
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>

      <ConfirmDialog
        open={confirmRemove !== null}
        onClose={() => setConfirmRemove(null)}
        onConfirm={() => {
          if (confirmRemove) deleteType.mutate(confirmRemove.id);
          setConfirmRemove(null);
        }}
        title="Remove job type?"
        description={
          confirmRemove
            ? `"${confirmRemove.label}" will no longer appear in the ${activeTab.label} job type list.`
            : undefined
        }
        confirmLabel="Remove"
        variant="danger"
        loading={deleteType.isPending}
      />
    </SettingsSection>
  );
}
