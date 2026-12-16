'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { UNCATEGORISED } from './statusVocabulary';

/**
 * Reorder (↑ ↓, per-user) + delete controls for a category band header.
 * Shared by the Replacement Pool and the availability grouped tables. Delete
 * is shown only for managed categories; it reassigns the band's vehicles to
 * Uncategorised server-side.
 */
export default function CategoryBandControls({
  name,
  count,
  managed,
  scope,
  onMoveUp,
  onMoveDown,
}: {
  name: string;
  count: number;
  managed: boolean;
  /** 'pool' | 'AVAILABLE' | 'LOUST' | 'CLOSE_RENTAL' */
  scope: string;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const del = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/pool-categories?scope=${encodeURIComponent(scope)}&name=${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Delete failed');
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Delete failed');
      return json.data as { moved: number };
    },
    onSuccess: () => {
      setConfirmDelete(false);
      toast.success(`Category "${name}" deleted`);
      queryClient.invalidateQueries({ queryKey: ['pool-categories'] });
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={`Move ${name} up`}
        title="Move category up (your view only)"
        onClick={onMoveUp}
        className="interactive touch-hit rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-ink"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" /></svg>
      </button>
      <button
        type="button"
        aria-label={`Move ${name} down`}
        title="Move category down (your view only)"
        onClick={onMoveDown}
        className="interactive touch-hit rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-ink"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
      {managed && (
        <button
          type="button"
          aria-label={`Delete category ${name}`}
          title="Delete this category"
          disabled={del.isPending}
          onClick={() => setConfirmDelete(true)}
          className={cn('interactive touch-hit rounded p-1 text-neutral-500 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => del.mutate()}
        variant="danger"
        title={count > 0 ? `Delete category "${name}"?` : `Delete empty category "${name}"?`}
        description={count > 0 ? `Its ${count} vehicle${count === 1 ? '' : 's'} will move to ${UNCATEGORISED}.` : undefined}
        confirmLabel="Delete category"
        loading={del.isPending}
      />
    </span>
  );
}
