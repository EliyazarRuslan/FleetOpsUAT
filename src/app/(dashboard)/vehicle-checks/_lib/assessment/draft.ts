// The CCE's working copy of an assessment and its live preview (spec
// 2026-10-26 §7, §10). Pure. The preview replays the draft's line edits on the
// engine lines the server last computed, with the same adjustments module the
// server uses, so totals and "needs manager" flags match what a save will
// store. Price table, allowance and panel choices change the engine lines
// themselves — those are re-priced by the server on save.
import {
  applyAdjustments, EMPTY_OPTIONS, totalsOf,
  type AdjustResult, type AssessmentTotals, type LineEdit, type ManualLine, type RemovedLine,
} from '@/lib/damageBilling/adjustments';
import type { EngineLine } from '@/lib/damageBilling/engine';
import { isValidRate } from '@/lib/damageBilling/rateCard';
import type { AssessmentView, PriceTable } from './types';

export interface AssessmentDraft {
  priceTable: PriceTable;
  mileageAllowanceKm: number | null;
  panelBeatingPanelIds: string[];
  panelOverrides: Record<string, string>;
  lineEdits: LineEdit[];
  manualLines: ManualLine[];
  removedLines: RemovedLine[];
  /** Logo sticker removal panels (null = none). */
  stickerPanels: number | null;
  /** Customer code typed by the CCE (null = keep the stored customer). */
  customerCode: string | null;
}

export function draftFromView(v: AssessmentView): AssessmentDraft {
  return {
    priceTable: v.priceTable,
    mileageAllowanceKm: v.mileageAllowanceKm,
    panelBeatingPanelIds: [...v.options.panelBeatingPanelIds],
    panelOverrides: { ...v.options.panelOverrides },
    lineEdits: v.options.lineEdits.map((e) => ({ ...e })),
    manualLines: v.options.manualLines.map((m) => ({ ...m })),
    removedLines: v.options.removedLines.map((r) => ({ ...r })),
    stickerPanels: v.options.stickerPanels ?? null,
    customerCode: null,
  };
}

export type DraftAction =
  | { type: 'priceTable'; value: PriceTable }
  | { type: 'allowance'; value: number | null }
  | { type: 'panelBeating'; panelId: string; on: boolean }
  | { type: 'panelOverride'; markId: string; panelId: string | null }
  | { type: 'editLine'; lineKey: string; engineAmount: number | null; amount: number | null; reason: string }
  | { type: 'removeLine'; lineKey: string; reason: string }
  | { type: 'restoreLine'; lineKey: string }
  | { type: 'addManual'; line: ManualLine }
  | { type: 'removeManual'; id: string }
  | { type: 'stickerPanels'; value: number | null }
  | { type: 'customerCode'; value: string };

function withEdit(d: AssessmentDraft, a: Extract<DraftAction, { type: 'editLine' }>): AssessmentDraft {
  const others = d.lineEdits.filter((e) => e.lineKey !== a.lineKey);
  // Back to the rate-card amount (or cleared on a "price needed" line) = no edit.
  const unchanged = a.amount === null || a.amount === a.engineAmount;
  const reason = a.reason.trim();
  return { ...d, lineEdits: unchanged ? others : [...others, { lineKey: a.lineKey, amount: a.amount, ...(reason ? { reason } : {}) }] };
}

function withOverride(d: AssessmentDraft, markId: string, panelId: string | null): AssessmentDraft {
  const { [markId]: _old, ...rest } = d.panelOverrides;
  return { ...d, panelOverrides: panelId ? { ...rest, [markId]: panelId } : rest };
}

export function draftReducer(d: AssessmentDraft, a: DraftAction): AssessmentDraft {
  switch (a.type) {
    case 'priceTable': return { ...d, priceTable: a.value };
    case 'allowance': return { ...d, mileageAllowanceKm: a.value };
    case 'panelBeating': {
      const rest = d.panelBeatingPanelIds.filter((p) => p !== a.panelId);
      return { ...d, panelBeatingPanelIds: a.on ? [...rest, a.panelId] : rest };
    }
    case 'panelOverride': return withOverride(d, a.markId, a.panelId);
    case 'editLine': return withEdit(d, a);
    case 'removeLine': return {
      ...d,
      lineEdits: d.lineEdits.filter((e) => e.lineKey !== a.lineKey),
      removedLines: [...d.removedLines.filter((r) => r.lineKey !== a.lineKey), { lineKey: a.lineKey, reason: a.reason.trim() }],
    };
    case 'restoreLine': return { ...d, removedLines: d.removedLines.filter((r) => r.lineKey !== a.lineKey) };
    case 'addManual': return { ...d, manualLines: [...d.manualLines, { ...a.line }] };
    case 'removeManual': return { ...d, manualLines: d.manualLines.filter((m) => m.id !== a.id) };
    case 'stickerPanels': return { ...d, stickerPanels: a.value && a.value > 0 ? a.value : null };
    case 'customerCode': return { ...d, customerCode: a.value.trim() || null };
  }
}

/** PATCH body: the full desired state plus the rowVersion the CCE saw. */
export function saveBodyOf(d: AssessmentDraft, rowVersion: string) {
  return {
    rowVersion,
    priceTable: d.priceTable,
    mileageAllowanceKm: d.mileageAllowanceKm,
    panelBeatingPanelIds: d.panelBeatingPanelIds,
    panelOverrides: d.panelOverrides,
    lineEdits: d.lineEdits.map((e) => ({ lineKey: e.lineKey, amount: e.amount, ...(e.reason ? { reason: e.reason } : {}) })),
    manualLines: d.manualLines,
    removedLines: d.removedLines,
    stickerPanels: d.stickerPanels,
    ...(d.customerCode ? { customerCode: d.customerCode } : {}),
  };
}

const sortedKeys = (o: Record<string, string>) => JSON.stringify(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const sortedIds = (ids: readonly string[]) => JSON.stringify([...ids].sort());
const byKey = <T extends { lineKey: string }>(list: readonly T[]) =>
  JSON.stringify([...list].sort((a, b) => a.lineKey.localeCompare(b.lineKey)));

/** Choices that change the engine lines (re-priced by the server on save). */
export function repriceNeeded(saved: AssessmentDraft, d: AssessmentDraft): boolean {
  return saved.priceTable !== d.priceTable
    || saved.mileageAllowanceKm !== d.mileageAllowanceKm
    || sortedIds(saved.panelBeatingPanelIds) !== sortedIds(d.panelBeatingPanelIds)
    || sortedKeys(saved.panelOverrides) !== sortedKeys(d.panelOverrides)
    || saved.stickerPanels !== d.stickerPanels;
}

export function sameDraft(a: AssessmentDraft, b: AssessmentDraft): boolean {
  return !repriceNeeded(a, b)
    && byKey(a.lineEdits) === byKey(b.lineEdits)
    && byKey(a.removedLines) === byKey(b.removedLines)
    && JSON.stringify(a.manualLines) === JSON.stringify(b.manualLines)
    && a.customerCode === b.customerCode;
}

const suffixOf = (key: string): number => Number(/#(\d+)$/.exec(key)?.[1] ?? 1);

/**
 * The engine lines behind the server's adjusted lines (kept + removed, at
 * their engine amounts). Duplicate keys (`KIND:x#2`) keep their order so the
 * replay assigns the same keys.
 */
export function engineLinesOf(v: AssessmentView): EngineLine[] {
  const all = [...v.recomputed.lines.filter((l) => !l.manual), ...v.recomputed.removed];
  return all
    .map((l, i) => ({ l, i }))
    .sort((a, b) => suffixOf(a.l.lineKey) - suffixOf(b.l.lineKey) || a.i - b.i)
    .map(({ l }) => ({
      kind: l.kind, label: l.label, markIds: l.markIds, panelIds: l.panelIds,
      quantity: l.quantity, unitRate: l.unitRate, amount: l.engineAmount, ...(l.code ? { code: l.code } : {}),
    }));
}

/**
 * Approved raises are not sent to the browser; an approved line's current
 * amount is a safe floor (raising past it shows as a new raise, as the server would).
 */
export function approvedRaisesOf(v: AssessmentView): Record<string, number> {
  return Object.fromEntries(v.recomputed.lines.filter((l) => l.approved && l.amount !== null).map((l) => [l.lineKey, l.amount as number]));
}

export interface Preview { result: AdjustResult; totals: AssessmentTotals }

export function previewOf(v: AssessmentView, d: AssessmentDraft): Preview {
  const result = applyAdjustments(engineLinesOf(v), {
    ...EMPTY_OPTIONS,
    panelBeatingPanelIds: d.panelBeatingPanelIds,
    panelOverrides: d.panelOverrides,
    lineEdits: d.lineEdits,
    manualLines: d.manualLines,
    removedLines: d.removedLines,
    approvedRaises: approvedRaisesOf(v),
  }, v.priceNeededManagerThreshold);
  return { result, totals: totalsOf(result.lines, v.gstRate) };
}

// ---------------------------------------------------------------- line edits

export type ChangeKind = 'same' | 'lower' | 'raise' | 'price' | 'clear';

/**
 * How an amount relates to the engine (rate card) amount. Pricing a "price
 * needed" line above `priceNeededThreshold` is a raise (D2, mirrors adjustments.ts).
 */
export function changeKindOf(engineAmount: number | null, amount: number | null, priceNeededThreshold = Number.POSITIVE_INFINITY): ChangeKind {
  if (amount === null) return 'clear';
  if (engineAmount === null) return amount > priceNeededThreshold ? 'raise' : 'price';
  if (amount < engineAmount) return 'lower';
  if (amount > engineAmount) return 'raise';
  return 'same';
}

/** Lowering or raising needs a reason; pricing a "price needed" line (at or below the threshold) does not. */
export const reasonRequired = (k: ChangeKind): boolean => k === 'lower' || k === 'raise';

/** Typed amount → dollars; '' = no amount; undefined = not a valid amount. */
export function parseAmount(text: string): number | null | undefined {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '');
  if (t === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  const n = Number(t);
  return isValidRate(n) ? n : undefined;
}

/** Typed allowance → whole km, null when empty, undefined when invalid. */
export function parseAllowance(text: string): number | null | undefined {
  const t = text.trim().replace(/,/g, '');
  if (t === '') return null;
  if (!/^\d{1,7}$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 1_000_000 ? n : undefined;
}
