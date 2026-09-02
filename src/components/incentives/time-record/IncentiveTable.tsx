'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import {
  DEFAULT_TYPES_BY_CATEGORY,
  putAdjustment,
  type ApiResponse,
  type IncentiveCategory,
  type IncentiveRow,
  type IncentiveTypeRow,
  type MobileClaimAmounts,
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

const fmt = (n: number | null): string => (n == null ? '' : n.toFixed(2));

/**
 * CCR Incentive Type table — top block of the Employee Monthly Time Record.
 * Rendered twice, side by side: DETAILING (CRSVC/CRRTL jobs) and RECOVERY
 * (CRSR / breakdown jobs). Works like the planner's Workshop & Job Scope
 * pairs: the CCE picks the incentive type, keys the amounts, adds/removes
 * rows, saves the set — each table saves only its own category.
 *
 * Amount $ (CCR) auto-suggests for the stock auto-fed types (OT Trip =
 * major-job claims, Detailing $2 = details × $2, $10 Daily WD = weekdays
 * worked, $20 Saturday = Saturdays worked, KPI $50 = 90+ jobs in the month),
 * each computed from the category's own jobs; a keyed value always wins over
 * the suggestion.
 */
export default function IncentiveTable({
  email,
  month,
  category,
  title,
  rows,
  mobileAmounts,
  canEdit,
}: {
  email: string;
  month: string;
  category: IncentiveCategory;
  title: string;
  rows: IncentiveRow[];
  mobileAmounts: MobileClaimAmounts;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DraftRow[]>([]);

  // Admin-managed catalogue (Settings → Incentive Types), one list per table;
  // this table's stock list is the fallback.
  const typesQuery = useQuery<ApiResponse<IncentiveTypeRow[]>>({
    queryKey: ['incentive-types'],
    queryFn: async () => {
      const res = await fetch('/api/settings/incentive-types');
      if (!res.ok) throw new Error('Failed to load types');
      const body = (await res.json().catch(() => ({}))) as ApiResponse<IncentiveTypeRow[]>;
      if (!body.success) throw new Error(body.error ?? 'Failed to load types');
      return body;
    },
    staleTime: 60_000,
  });
  // Catalogue = this table's active Settings rows; the stock list is only a
  // fallback while the catalogue request is unavailable.
  const catalogue: string[] =
    typesQuery.data?.data?.flatMap((t) => (t.active && t.category === category ? [t.label] : [])) ??
    [...DEFAULT_TYPES_BY_CATEGORY[category]];
  // O(1) membership for the render loops below.
  const catalogueLower = new Set(catalogue.map((t) => t.toLowerCase()));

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
            : [{
                incentiveType: r.incentiveType.trim(),
                amountCcr: num(r.amountCcr),
                amountAdmin: num(r.amountAdmin),
              }],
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

  const setCell = (i: number, key: keyof DraftRow, value: string) =>
    setDraft((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));

  /** Auto-calculated CCR suggestion for the stock auto-fed types — derived
   *  server-side from the month's reports (see autoIncentives.ts). */
  const autoCcr = (type: string): number | null => {
    const t = type.toLowerCase();
    if (t.includes('ot trip')) return mobileAmounts.otTripAmount || null;
    if (t.includes('detailing')) return mobileAmounts.detailingAmount || null;
    if (t.includes('daily wd')) return mobileAmounts.dailyWdAmount || null;
    if (t.includes('saturday')) return mobileAmounts.saturdayAmount || null;
    if (t.includes('kpi')) return mobileAmounts.kpiAmount || null;
    return null;
  };

  // Always show the full catalogue (saved amounts overlaid by label), plus any
  // saved custom rows outside it — a month with two keyed rows still renders
  // the whole record-sheet table.
  const savedByLabel = new Map(rows.map((r) => [r.incentiveType.toLowerCase(), r]));
  const display: IncentiveRow[] = [
    ...catalogue.map(
      (t) =>
        savedByLabel.get(t.toLowerCase()) ??
        { category, incentiveType: t, amountCcr: null, amountAdmin: null },
    ),
    ...rows.filter((r) => !catalogueLower.has(r.incentiveType.toLowerCase())),
  ];

  const effectiveCcr = (r: IncentiveRow): number | null => r.amountCcr ?? autoCcr(r.incentiveType);
  const totalCcr = display.reduce((s, r) => s + (effectiveCcr(r) ?? 0), 0);
  const totalAdmin = display.reduce((s, r) => s + (r.amountAdmin ?? 0), 0);

  const cellCls = 'border-b border-[var(--color-warm-border)] px-3 py-1.5 text-sm';
  const inputCls = 'h-11 rounded-full border border-[var(--color-warm-border)] bg-white px-4 text-sm focus:border-charcoal focus:outline-none';

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between">
        <span className="flex items-baseline gap-2">
          <span className="text-sm font-extrabold tracking-[var(--tracking-label)] text-charcoal uppercase">
            {title}
          </span>
          <span className="text-2xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
            CCR / SRT Incentives
          </span>
        </span>
        {canEdit && !editing && (
          <Button size="compact" variant="outline" onClick={startEdit}>Edit</Button>
        )}
      </div>

      {!editing ? (
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-charcoal text-2xs font-semibold tracking-[var(--tracking-label)] text-white uppercase">
              <th className="w-10 rounded-tl-lg px-3 py-2">S/N</th>
              <th className="px-3 py-2 text-left">CCR Incentive Type</th>
              <th className="w-32 px-3 py-2 text-right">Amount $ (CCR)</th>
              <th className="w-40 rounded-tr-lg px-3 py-2 text-right">Amount $ (Admin Check)</th>
            </tr>
          </thead>
          <tbody>
            {display.map((r, i) => {
              const ccr = effectiveCcr(r);
              const suggested = r.amountCcr == null && ccr != null;
              return (
                <tr key={r.incentiveType} className="bg-white">
                  <td className={`${cellCls} text-center text-neutral-400`}>{i + 1}</td>
                  <td className={`${cellCls} font-medium text-charcoal`}>{r.incentiveType}</td>
                  <td className={`${cellCls} text-right tabular-nums`}>
                    {suggested && (
                      <span className="mr-1 rounded bg-[var(--color-primary)]/15 px-1 py-px text-[9px] font-bold text-[var(--color-primary-dark,#b47500)]" title="Auto-calculated from the month's reports">
                        AUTO
                      </span>
                    )}
                    {fmt(ccr)}
                  </td>
                  <td className={`${cellCls} text-right tabular-nums`}>{fmt(r.amountAdmin)}</td>
                </tr>
              );
            })}
            <tr className="bg-[var(--color-cream)]/70 font-bold text-charcoal">
              <td className="border-t-2 border-charcoal px-3 py-1.5" />
              <td className="border-t-2 border-charcoal px-3 py-1.5 text-right">Total</td>
              <td className="border-t-2 border-charcoal px-3 py-1.5 text-right tabular-nums">{totalCcr ? totalCcr.toFixed(2) : ''}</td>
              <td className="border-t-2 border-charcoal px-3 py-1.5 text-right tabular-nums">{totalAdmin ? totalAdmin.toFixed(2) : ''}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <div className="rounded-2xl border border-[var(--color-warm-border)] bg-white p-4">
          <div className="space-y-2">
            {draft.map((r, i) => (
              <div key={r.uid} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-xs text-neutral-400 tabular-nums">{i + 1}</span>
                <select
                  value={r.incentiveType}
                  onChange={(e) => setCell(i, 'incentiveType', e.target.value)}
                  aria-label="Incentive type"
                  className={`${inputCls} w-64 shrink-0 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%226%22><path d=%22M0 0l5 6 5-6z%22 fill=%22%231C1C1E%22/></svg>')] bg-[position:right_1.1rem_center] bg-no-repeat pr-9`}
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
                  placeholder={(() => { const a = autoCcr(r.incentiveType); return a != null ? a.toFixed(2) : 'Amount $ (CCR)'; })()}
                  aria-label="Amount CCR"
                  className={`${inputCls} min-w-0 flex-1`}
                />
                <input
                  type="number" min="0" step="0.01"
                  value={r.amountAdmin}
                  onChange={(e) => setCell(i, 'amountAdmin', e.target.value)}
                  placeholder="Amount $ (Admin)"
                  aria-label="Amount admin check"
                  className={`${inputCls} min-w-0 flex-1`}
                />
                <button
                  type="button"
                  onClick={() => setDraft((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label="Remove row"
                  className="interactive shrink-0 rounded p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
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
              onClick={() => setDraft((prev) => [...prev, { uid: nextDraftUid(), incentiveType: '', amountCcr: '', amountAdmin: '' }])}
              className="interactive rounded-full border border-dashed border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-500 hover:border-charcoal hover:text-charcoal"
            >
              + Add incentive
            </button>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="sm" onClick={() => saveMutation.mutate(draft)} disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving…' : 'Save Table'}
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
