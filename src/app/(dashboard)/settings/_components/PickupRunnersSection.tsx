'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner, TableRowSkeleton } from './skeletons';

interface RunnerRow {
  id: number;
  name: string;
  active: number;
}

/** CRUD list for the Pick Up By dropdown values surfaced in Command Center. */
export default function PickupRunnersSection() {
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<RunnerRow | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: RunnerRow[]; error?: string }>({
    queryKey: ['pickup-runners'],
    queryFn: async () => {
      const res = await fetch('/api/settings/pickup-runners');
      if (!res.ok) throw new Error('Failed to load pickup runners');
      return res.json();
    },
  });

  const createRunner = useMutation({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/settings/pickup-runners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pickup-runners'] });
      setNewName('');
      setShowAdd(false);
    },
  });

  const removeRunner = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/pickup-runners/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pickup-runners'] });
      setConfirmRemove(null);
    },
  });

  const runners = data?.data ?? [];
  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load runners')
    : data?.error ?? null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    createRunner.mutate(trimmed);
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="Pickup Runners"
      description={
        <>Manage the runners who appear in the Command Center &ldquo;Pick Up By&rdquo; column. Remove when staff leave; historical job records are preserved.</>
      }
      actions={
        <Button
          variant="primary"
          onClick={() => {
            setShowAdd((v) => !v);
            setNewName('');
          }}
        >
          {showAdd ? 'Close' : '+ Add Runner'}
        </Button>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {showAdd && (
        <form onSubmit={handleSubmit} className="card p-4">
          <label htmlFor="runner-new" className="label-th block mb-1">Add runner</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="runner-new"
              ref={(el) => { el?.focus(); }}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Kumar"
              maxLength={100}
              className="flex-1 min-w-0 h-9 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={createRunner.isPending || newName.trim().length === 0}
              loading={createRunner.isPending}
            >
              {createRunner.isPending ? 'Adding…' : 'Create'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => { setShowAdd(false); setNewName(''); }}
              disabled={createRunner.isPending}
            >
              Cancel
            </Button>
          </div>
          {createRunner.isError && (
            <p className="mt-2 text-xs text-red-600">{createRunner.error.message}</p>
          )}
        </form>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div aria-busy="true" aria-label="Loading runners">
            {Array.from({ length: 5 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={2} />
            ))}
          </div>
        </div>
      ) : runners.length === 0 ? (
        <EmptyState
          title="No runners yet"
          description="Add one above to populate the Pick Up By dropdown."
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {/* Mobile list (<md) */}
        <ul className="md:hidden divide-y divide-neutral-100">
          {runners.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex-1 min-w-0 truncate text-sm font-semibold text-charcoal">{r.name}</span>
              <button
                type="button"
                onClick={() => setConfirmRemove(r)}
                className="shrink-0 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>

        {/* Desktop / tablet table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-neutral-50/80">
                <th className="px-4 py-3 text-left label-th">Name</th>
                <th className="px-4 py-3 text-right label-th w-24">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {runners.map((r) => (
                <tr key={r.id} className="hover:bg-neutral-50/50">
                  <td className="px-4 py-2.5 font-semibold text-charcoal">{r.name}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(r)}
                      className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      <Dialog
        isOpen={confirmRemove !== null}
        onClose={removeRunner.isPending ? () => {} : () => setConfirmRemove(null)}
        variant="modal"
        ariaLabel="Remove runner"
        blockBackdropClose={removeRunner.isPending}
      >
        {confirmRemove && (
          <div className="p-6">
            <h3 className="text-base font-semibold text-charcoal">Remove runner?</h3>
            <p className="mt-2 text-xs text-neutral-600">
              <span className="font-semibold text-charcoal">{confirmRemove.name}</span> will no longer appear in the Pick Up By dropdown. Existing job records referencing this name stay untouched.
            </p>
            {removeRunner.isError && (
              <p className="mt-3 text-xs text-red-600">{removeRunner.error?.message}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setConfirmRemove(null)}
                disabled={removeRunner.isPending}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => removeRunner.mutate(confirmRemove.id)}
                disabled={removeRunner.isPending}
                loading={removeRunner.isPending}
              >
                {removeRunner.isPending ? 'Removing…' : 'Remove'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </SettingsSection>
  );
}
