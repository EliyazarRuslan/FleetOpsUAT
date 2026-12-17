'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import { tablistKeyDown } from '@/components/ui/tabs';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NameDialog from './NameDialog';
import { nameDialogKey, type NameDialogTarget } from './nameDraft';

interface JobType {
  id: number;
  label: string;
}

type JobTypeCategory = 'DETAILING' | 'RECOVERY';

const CATEGORY_TABS: { key: JobTypeCategory; label: string; hint: string }[] = [
  { key: 'DETAILING', label: 'Detailing', hint: 'Add/Edit Job forms on the planner' },
  { key: 'RECOVERY', label: 'Recovery', hint: 'Recovery/Breakdown job form' },
];

/** One job type: name, rename (opens the dialog) and remove (confirmed). */
function JobTypeRow({ jobType: t, onRename, onRemove }: { jobType: JobType; onRename: () => void; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-2 px-4 py-2.5">
      <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">{t.label}</span>
      <button
        type="button"
        onClick={onRename}
        title={`Rename ${t.label}`}
        aria-label={`Rename ${t.label}`}
        className="interactive touch-hit rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-ink"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
        </svg>
      </button>
      <Button variant="danger" size="compact" onClick={onRemove} aria-label={`Remove ${t.label}`}>
        Remove
      </Button>
    </li>
  );
}

/** Admin-editable Job Type dropdown options. Two independent lists: the
 *  planner's Add/Edit forms use Detailing types, the Recovery/Breakdown
 *  flow uses Recovery types. */
export default function JobTypesSection() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<JobTypeCategory>('DETAILING');
  // One dialog for add and rename; `error` is for Remove.
  const [dialog, setDialog] = useState<NameDialogTarget<JobType>>(null);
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
    setDialog(null);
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
    onSuccess: () => { setDialog(null); invalidate(); },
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
    onSuccess: () => { setDialog(null); invalidate(); },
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

  const openDialog = (target: NonNullable<NameDialogTarget<JobType>>) => {
    addType.reset();
    renameType.reset();
    setDialog(target);
  };
  const editing = dialog?.mode === 'edit' ? dialog.row : null;
  const saveMutation = editing ? renameType : addType;
  const submitName = (label: string) => {
    if (editing) renameType.mutate({ id: editing.id, label });
    else addType.mutate(label);
  };

  return (
    <SettingsSection
      eyebrow="Operations"
      title="Job Types"
      description="Two independent lists: Detailing types feed the planner's Add/Edit Job forms; Recovery types feed the Recovery/Breakdown form. Removing one doesn't change jobs already saved with it."
      toolbar={
        <div className="flex w-full flex-wrap items-center gap-2">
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
                className={`interactive touch-hit rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                  category === t.key
                    ? 'bg-inverse text-on-inverse'
                    : 'text-neutral-500 hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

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
            Add job type
          </Button>
          {error && <span role="alert" className="text-xs text-[var(--status-danger-fg)] basis-full sm:basis-auto">{error}</span>}
        </div>
      }
    >
      <div className="card p-0 overflow-hidden">
        <ul className="divide-y divide-neutral-100">
          {jobTypes.length === 0 && (
            <li className="px-4 py-6 text-center text-xs italic text-neutral-500">
              No {activeTab.label.toLowerCase()} job types yet. Use “Add job type” to create one.
            </li>
          )}
          {jobTypes.map((t) => (
            <JobTypeRow
              key={t.id}
              jobType={t}
              onRename={() => openDialog({ mode: 'edit', row: t })}
              onRemove={() => setConfirmRemove(t)}
            />
          ))}
        </ul>
      </div>

      <NameDialog
        key={`${category}-${nameDialogKey(dialog)}`}
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={editing ? 'Rename job type' : `Add ${activeTab.label.toLowerCase()} job type`}
        description={editing ? 'Jobs already saved with the old name keep it.' : `Shown on the ${activeTab.hint}.`}
        label="Job type"
        placeholder={category === 'RECOVERY' ? 'e.g. Winching' : 'e.g. Tyre change'}
        initial={editing?.label ?? ''}
        minLength={2}
        primaryLabel={editing ? 'Save changes' : 'Add job type'}
        saving={saveMutation.isPending}
        error={saveMutation.error?.message}
        onSubmit={submitName}
      />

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
