'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import type { IncentiveCategory, IncentiveTypeRow } from '@/components/incentives/time-record/types';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

interface DraftType {
  label: string;
  active: boolean;
}

const pill =
  'h-10 rounded-full border border-[var(--color-warm-border)] bg-surface-raised px-4 text-sm focus:border-ink focus:outline-none';

/**
 * One incentive table's type list (DETAILING or RECOVERY) — view as pills,
 * edit as an ordered list. Saving submits only this category; the other
 * table's list is untouched server-side.
 */
export default function IncentiveTypeCategoryEditor({
  category,
  title,
  hint,
  types,
}: {
  category: IncentiveCategory;
  title: string;
  hint: string;
  types: IncentiveTypeRow[];
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<DraftType[] | null>(null);

  const saveMutation = useMutation({
    mutationFn: async (rows: DraftType[]) => {
      const res = await fetch('/api/settings/incentive-types', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, types: rows.filter((r) => r.label.trim() !== '') }),
      });
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as ApiResponse<IncentiveTypeRow[]>;
        throw new Error(failed.error ?? 'Save failed');
      }
      const body = (await res.json()) as ApiResponse<IncentiveTypeRow[]>;
      if (!body.success) throw new Error(body.error ?? 'Save failed');
    },
    onSuccess: () => {
      toast.success(`${title} incentive types saved`);
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ['incentive-types'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const setCell = (i: number, patch: Partial<DraftType>) =>
    setDraft((prev) => (prev ? prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) : prev));

  return (
    <section aria-labelledby={`incentive-types-${category}`} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h4
            id={`incentive-types-${category}`}
            className="text-sm font-extrabold tracking-[var(--tracking-label)] text-ink uppercase"
          >
            {title}
          </h4>
          <span className="text-2xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
            {hint}
          </span>
        </div>
        {draft == null && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDraft(types.map((t) => ({ label: t.label, active: t.active })))}
          >
            Edit
          </Button>
        )}
      </div>

      {draft == null ? (
        <ul className="flex flex-wrap gap-2">
          {types.map((t, i) => (
            <li
              key={t.id}
              className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm ${
                t.active
                  ? 'border-[var(--color-warm-border)] bg-surface-raised text-ink'
                  : 'border-dashed border-neutral-300 bg-neutral-50 text-neutral-400 line-through'
              }`}
            >
              <span className="text-2xs font-semibold text-neutral-400 tabular-nums">{i + 1}</span>
              {t.label}
            </li>
          ))}
          {types.length === 0 && <li className="text-sm text-neutral-400">No types yet.</li>}
        </ul>
      ) : (
        <div className="space-y-2 rounded-2xl border border-[var(--color-warm-border)] bg-surface-raised p-4">
          {draft.map((r, i) => (
            <div key={i} className="flex items-center gap-2"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity */}
              <span className="w-6 shrink-0 text-xs text-neutral-400 tabular-nums">{i + 1}</span>
              <input
                type="text"
                maxLength={100}
                value={r.label}
                onChange={(e) => setCell(i, { label: e.target.value })}
                placeholder="Incentive type label"
                aria-label={`${title} incentive type label`}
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
                className="interactive shrink-0 rounded p-1 text-neutral-400 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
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
                {saveMutation.isPending ? 'Saving…' : `Save ${title} Types`}
              </Button>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
