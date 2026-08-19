'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';

interface TypeRow {
  id: number;
  label: string;
  seq: number;
  active: boolean;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

interface DraftType {
  label: string;
  active: boolean;
}

/**
 * Settings → Incentive Types — the catalogue behind the Employee Monthly Time
 * Record's incentive dropdown. super_admin adds/renames/retires types; the
 * editor submits the full ordered list (seq = position).
 */
export default function IncentiveTypesSection() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<DraftType[] | null>(null);

  const query = useQuery<ApiResponse<TypeRow[]>>({
    queryKey: ['incentive-types'],
    queryFn: async () => {
      const res = await fetch('/api/settings/incentive-types');
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as ApiResponse<TypeRow[]>;
        throw new Error(failed.error ?? 'Failed to load');
      }
      const body = (await res.json().catch(() => ({}))) as ApiResponse<TypeRow[]>;
      if (!body.success) throw new Error(body.error ?? 'Failed to load');
      return body;
    },
  });
  const types = query.data?.data ?? [];

  const saveMutation = useMutation({
    mutationFn: async (rows: DraftType[]) => {
      const res = await fetch('/api/settings/incentive-types', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ types: rows.filter((r) => r.label.trim() !== '') }),
      });
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as ApiResponse<TypeRow[]>;
        throw new Error(failed.error ?? 'Save failed');
      }
      const body = (await res.json().catch(() => ({}))) as ApiResponse<TypeRow[]>;
      if (!body.success) throw new Error(body.error ?? 'Save failed');
    },
    onSuccess: () => {
      toast.success('Incentive types saved');
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ['incentive-types'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const setCell = (i: number, patch: Partial<DraftType>) =>
    setDraft((prev) => (prev ? prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) : prev));

  const pill =
    'h-10 rounded-full border border-[var(--color-warm-border)] bg-white px-4 text-sm focus:border-charcoal focus:outline-none';

  return (
    <div className="card space-y-4 p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-charcoal">Incentive Types</h3>
          <p className="text-xs text-neutral-500">
            Options offered in the Incentives record sheet&apos;s type dropdown. Inactive types stay
            on saved months but stop being offered.
          </p>
        </div>
        {draft == null && (
          <Button size="sm" variant="outline" onClick={() => setDraft(types.map((t) => ({ label: t.label, active: t.active })))}>
            Edit
          </Button>
        )}
      </div>

      {query.isLoading ? (
        <div className="flex justify-center py-6"><Spinner /></div>
      ) : query.isError ? (
        <p className="text-sm text-[var(--color-danger)]">
          {query.error instanceof Error ? query.error.message : 'Failed to load'}
        </p>
      ) : draft == null ? (
        <ul className="flex flex-wrap gap-2">
          {types.map((t) => (
            <li
              key={t.id}
              className={`rounded-full border px-3.5 py-1.5 text-sm ${
                t.active
                  ? 'border-[var(--color-warm-border)] bg-white text-charcoal'
                  : 'border-dashed border-neutral-300 bg-neutral-50 text-neutral-400 line-through'
              }`}
            >
              {t.label}
            </li>
          ))}
          {types.length === 0 && <li className="text-sm text-neutral-400">No types yet.</li>}
        </ul>
      ) : (
        <div className="space-y-2">
          {draft.map((r, i) => (
            <div key={i} className="flex items-center gap-2"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity */}
              <input
                type="text"
                maxLength={100}
                value={r.label}
                onChange={(e) => setCell(i, { label: e.target.value })}
                placeholder="Incentive type label"
                aria-label="Incentive type label"
                className={`${pill} min-w-0 flex-1`}
              />
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-neutral-600">
                <input
                  type="checkbox"
                  checked={r.active}
                  onChange={(e) => setCell(i, { active: e.target.checked })}
                />
                Active
              </label>
              <button
                type="button"
                onClick={() => setDraft((prev) => (prev ? prev.filter((_, idx) => idx !== i) : prev))}
                aria-label="Remove type"
                className="interactive shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600"
              >
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          ))}
          <div className="flex items-center justify-between pt-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDraft((prev) => [...(prev ?? []), { label: '', active: true }])}
            >
              + Add type
            </Button>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
              <Button size="sm" onClick={() => saveMutation.mutate(draft)} disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving…' : 'Save Types'}
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
