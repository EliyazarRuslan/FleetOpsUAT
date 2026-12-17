'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import IncentiveViewTable from './IncentiveViewTable';
import { duplicateTypes, typeOptionsFor } from './incentiveDraft';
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
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          <span className="text-xs text-neutral-500">CCR / SRT incentives</span>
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
          onSave={() => {
            const dupes = duplicateTypes(draft.map((r) => r.incentiveType));
            if (dupes.length > 0) toast.error(`${dupes.join(', ')} is listed more than once`);
            else saveMutation.mutate(draft);
          }}
        />
      )}
    </div>
  );
}

/* ── Edit mode ──────────────────────────────────────────────────────── */

/** Number column, type column and the two amounts share one grid so every row lines up and fits the panel. */
const ROW_GRID = 'grid grid-cols-[1.25rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2';
const INPUT = 'h-9 w-full min-w-0 rounded-md border border-neutral-200 bg-surface-raised px-3 text-sm tabular-nums placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1';

function DraftRowFields({
  row,
  index,
  options,
  amounts,
  onCell,
  onRemove,
}: {
  row: DraftRow;
  index: number;
  options: string[];
  amounts: AutoAmountsView;
  onCell: (key: keyof DraftRow, value: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className={ROW_GRID}>
      <span className="text-xs text-neutral-500 tabular-nums">{index + 1}</span>
      <Select
        aria-label={`Incentive type, row ${index + 1}`}
        placeholder="Select incentive type…"
        value={row.incentiveType}
        onChange={(e) => onCell('incentiveType', e.target.value)}
        options={options.map((t) => ({ value: t, label: t }))}
        className="min-w-0"
      />
      <input
        type="number" min="0" step="0.01" inputMode="decimal"
        value={row.amountCcr}
        onChange={(e) => onCell('amountCcr', e.target.value)}
        placeholder={autoGross(row.incentiveType, amounts)?.toFixed(2) ?? '0.00'}
        aria-label={`Amount (SGD) (CCR), row ${index + 1}`}
        className={INPUT}
      />
      <input
        type="number" min="0" step="0.01" inputMode="decimal"
        value={row.amountAdmin}
        onChange={(e) => onCell('amountAdmin', e.target.value)}
        placeholder="0.00"
        aria-label={`Amount (SGD) (Admin), row ${index + 1}`}
        className={INPUT}
      />
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove row ${index + 1}`}
        className="interactive touch-hit flex size-8 items-center justify-center rounded-md text-neutral-500 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] focus-visible:outline-2 focus-visible:outline-ink"
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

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
  const types = draft.map((r) => r.incentiveType);
  const dupes = duplicateTypes(types);
  const setCell = (i: number, key: keyof DraftRow, value: string) =>
    onChange(draft.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  const removeRow = (i: number) => onChange(draft.filter((_, idx) => idx !== i));
  const addRow = () => onChange([...draft, { uid: nextDraftUid(), incentiveType: '', amountCcr: '', amountAdmin: '' }]);
  const canAdd = typeOptionsFor(catalogue, [...types, ''], types.length).length > 0;

  return (
    <div className="rounded-2xl border border-[var(--color-warm-border)] bg-surface-raised p-4">
      <div className={`${ROW_GRID} mb-1 text-xs font-medium text-neutral-500`} aria-hidden>
        <span>#</span><span>Incentive type</span><span>Amount (SGD) (CCR)</span><span>Amount (SGD) (Admin)</span><span />
      </div>
      <div className="space-y-2">
        {draft.map((r, i) => (
          <DraftRowFields
            key={r.uid}
            row={r}
            index={i}
            options={typeOptionsFor(catalogue, types, i)}
            amounts={amounts}
            onCell={(key, value) => setCell(i, key, value)}
            onRemove={() => removeRow(i)}
          />
        ))}
      </div>
      {dupes.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-[var(--status-danger-fg)]">
          {dupes.join(', ')} is listed more than once. Keep one row per incentive type.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={addRow}
          disabled={!canAdd}
          title={canAdd ? undefined : 'Every incentive type already has a row'}
          className={`interactive touch-hit rounded-md border border-dashed border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-500 hover:border-ink hover:text-ink ${DISABLED_CONTROL}`}
        >
          + Add incentive
        </button>
        <span className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button size="sm" onClick={onSave} disabled={saving || dupes.length > 0}>{saving ? 'Saving…' : 'Save table'}</Button>
        </span>
      </div>
    </div>
  );
}
