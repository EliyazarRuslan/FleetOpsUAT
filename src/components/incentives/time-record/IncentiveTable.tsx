'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import IncentiveViewTable from './IncentiveViewTable';
import { autoGross } from './ledger.helpers';
import {
  DEFAULT_TYPES_BY_CATEGORY,
  putAdjustment,
  type ApiResponse,
  type AutoAmountsView,
  type IncentiveCategory,
  type IncentiveRow,
  type IncentiveTypeRow,
  type TimesheetDay,
} from './types';

interface DraftRow {
  /** Stable per-row identity for React keys — rows are added/removed freely. */
  uid: string;
  incentiveType: string;
  amountCcr: string;
  amountAdmin: string;
}

let draftUidSeq = 0;
const nextDraftUid = (): string => `draft-${++draftUidSeq}`;

const toDraft = (rows: IncentiveRow[]): DraftRow[] =>
  rows.map((r) => ({
    uid: nextDraftUid(),
    incentiveType: r.incentiveType,
    amountCcr: r.amountCcr == null ? '' : String(r.amountCcr),
    amountAdmin: r.amountAdmin == null ? '' : String(r.amountAdmin),
  }));

const num = (s: string): number | null => {
  if (s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

async function fetchIncentiveTypes(): Promise<ApiResponse<IncentiveTypeRow[]>> {
  const res = await fetch('/api/settings/incentive-types');
  if (!res.ok) throw new Error('Failed to load types');
  const body = (await res.json().catch(() => ({}))) as ApiResponse<IncentiveTypeRow[]>;
  if (!body.success) throw new Error(body.error ?? 'Failed to load types');
  return body;
}

/** Full catalogue (saved amounts overlaid by label) plus saved custom rows outside it. */
function displayRows(category: IncentiveCategory, catalogue: string[], rows: IncentiveRow[]): IncentiveRow[] {
  const savedByLabel = new Map(rows.map((r) => [r.incentiveType.toLowerCase(), r]));
  const catalogueLower = new Set(catalogue.map((t) => t.toLowerCase()));
  return [
    ...catalogue.map((t) => savedByLabel.get(t.toLowerCase()) ?? { category, incentiveType: t, amountCcr: null, amountAdmin: null }),
    ...rows.filter((r) => !catalogueLower.has(r.incentiveType.toLowerCase())),
  ];
}

/**
 * CCR Incentive Type table — top block of the Employee Monthly Time Record.
 * Rendered twice, side by side: DETAILING (CRSVC/CRRTL jobs) and RECOVERY
 * (CRSR / breakdown jobs). Works like the planner's Workshop & Job Scope
 * pairs: the CCE picks the incentive type, keys the amounts, adds/removes
 * rows, saves the set — each table saves only its own category.
 *
 * Amount $ (CCR) auto-suggests for the auto-fed types (OT Trip = major-job
 * claims, Detailing $2 = details × $2, $10 Daily WD / $20 Saturday = days
 * with a CCE-assigned job, Breakdown incentives = roster duty (Recovery
 * only), KPI $50 = 90+ jobs), net of the deductions aimed at that line; a
 * keyed value always wins over the suggestion.
 */
export default function IncentiveTable({
  email,
  month,
  category,
  title,
  rows,
  mobileAmounts,
  days,
  canEdit,
  onOpenDay,
}: {
  email: string;
  month: string;
  category: IncentiveCategory;
  title: string;
  rows: IncentiveRow[];
  mobileAmounts: AutoAmountsView;
  days: TimesheetDay[];
  canEdit: boolean;
  onOpenDay: (date: string) => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DraftRow[]>([]);

  // Admin-managed catalogue (Settings → Incentive Types), one list per table;
  // this table's stock list is the fallback while the request is unavailable.
  const typesQuery = useQuery<ApiResponse<IncentiveTypeRow[]>>({
    queryKey: ['incentive-types'],
    queryFn: fetchIncentiveTypes,
    staleTime: 60_000,
  });
  const catalogue: string[] =
    typesQuery.data?.data?.flatMap((t) => (t.active && t.category === category ? [t.label] : [])) ??
    [...DEFAULT_TYPES_BY_CATEGORY[category]];
  const display = displayRows(category, catalogue, rows);

  const saveMutation = useMutation({
    mutationFn: (payload: DraftRow[]) =>
      putAdjustment({
        kind: 'incentive-rows',
        email,
        month,
        category,
        rows: payload.flatMap((r) =>
          r.incentiveType.trim() === ''
            ? []
            : [{ incentiveType: r.incentiveType.trim(), amountCcr: num(r.amountCcr), amountAdmin: num(r.amountAdmin) }],
        ),
      }),
    onSuccess: () => {
      toast.success('Incentive table saved');
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const startEdit = () => {
    setDraft(toDraft(display));
    setEditing(true);
  };

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between">
        <span className="flex items-baseline gap-2">
          <span className="text-sm font-extrabold tracking-[var(--tracking-label)] text-ink uppercase">{title}</span>
          <span className="text-2xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">CCR / SRT Incentives</span>
        </span>
        {canEdit && !editing && (
          <Button size="compact" variant="outline" onClick={startEdit}>Edit</Button>
        )}
      </div>

      {!editing ? (
        <IncentiveViewTable category={category} display={display} amounts={mobileAmounts} days={days} onOpenDay={onOpenDay} />
      ) : (
        <IncentiveDraftEditor
          draft={draft}
          catalogue={catalogue}
          amounts={mobileAmounts}
          saving={saveMutation.isPending}
          onChange={setDraft}
          onCancel={() => setEditing(false)}
          onSave={() => saveMutation.mutate(draft)}
        />
      )}
    </div>
  );
}

/* ── Edit mode ──────────────────────────────────────────────────────── */

const INPUT = 'h-11 rounded-full border border-[var(--color-warm-border)] bg-surface-raised px-4 text-sm focus:border-ink focus:outline-none';
const SELECT_ARROW = "bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%226%22><path d=%22M0 0l5 6 5-6z%22 fill=%22%231C1C1E%22/></svg>')] bg-[position:right_1.1rem_center] bg-no-repeat pr-9";

function IncentiveDraftEditor({
  draft,
  catalogue,
  amounts,
  saving,
  onChange,
  onCancel,
  onSave,
}: {
  draft: DraftRow[];
  catalogue: string[];
  amounts: AutoAmountsView;
  saving: boolean;
  onChange: (next: DraftRow[]) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const catalogueLower = new Set(catalogue.map((t) => t.toLowerCase()));
  const setCell = (i: number, key: keyof DraftRow, value: string) =>
    onChange(draft.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  const removeRow = (i: number) => onChange(draft.filter((_, idx) => idx !== i));
  const addRow = () => onChange([...draft, { uid: nextDraftUid(), incentiveType: '', amountCcr: '', amountAdmin: '' }]);

  return (
    <div className="rounded-2xl border border-[var(--color-warm-border)] bg-surface-raised p-4">
      <div className="space-y-2">
        {draft.map((r, i) => (
          <div key={r.uid} className="flex items-center gap-2">
            <span className="w-6 shrink-0 text-xs text-neutral-400 tabular-nums">{i + 1}</span>
            <select
              value={r.incentiveType}
              onChange={(e) => setCell(i, 'incentiveType', e.target.value)}
              aria-label="Incentive type"
              className={`${INPUT} w-64 shrink-0 appearance-none ${SELECT_ARROW}`}
            >
              <option value="">Select incentive type…</option>
              {catalogue.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
              {r.incentiveType !== '' && !catalogueLower.has(r.incentiveType.toLowerCase()) && (
                <option value={r.incentiveType}>{r.incentiveType}</option>
              )}
            </select>
            <input
              type="number" min="0" step="0.01"
              value={r.amountCcr}
              onChange={(e) => setCell(i, 'amountCcr', e.target.value)}
              placeholder={autoGross(r.incentiveType, amounts)?.toFixed(2) ?? 'Amount $ (CCR)'}
              aria-label="Amount CCR"
              className={`${INPUT} min-w-0 flex-1`}
            />
            <input
              type="number" min="0" step="0.01"
              value={r.amountAdmin}
              onChange={(e) => setCell(i, 'amountAdmin', e.target.value)}
              placeholder="Amount $ (Admin)"
              aria-label="Amount admin check"
              className={`${INPUT} min-w-0 flex-1`}
            />
            <button
              type="button"
              onClick={() => removeRow(i)}
              aria-label="Remove row"
              className="interactive shrink-0 rounded p-1.5 text-neutral-400 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
            >
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <button
          type="button"
          onClick={addRow}
          className="interactive rounded-full border border-dashed border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-500 hover:border-ink hover:text-ink"
        >
          + Add incentive
        </button>
        <span className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button size="sm" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save Table'}</Button>
        </span>
      </div>
    </div>
  );
}
