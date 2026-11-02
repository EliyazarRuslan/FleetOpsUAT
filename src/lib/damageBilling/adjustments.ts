// CCE adjustments on top of the pricing engine (spec 2026-10-26 §2 decision 1,
// §7, §10). Pure, client-safe: the server replays these on every save against
// a fresh engine run, so client amounts are only ever proposals.
//
// What counts as a raise (needs a manager):
// - an engine-priced line edited ABOVE its engine amount;
// - a CCE manual line above $0 — otherwise removing an engine line and
//   re-adding it by hand at a higher amount would skip the manager.
// - pricing a "price needed" line (engine amount null) ABOVE the manager
//   threshold (setting damage_billing.price_needed_manager_threshold, default
//   $300 — user decision D2, 2026-11-02).
// NOT a raise:
// - pricing a "price needed" line at or below that threshold;
// - lowering or removing a line (needs a reason instead).
// A raise the manager approved stays approved while the amount stays at or
// below the approved amount; anything higher is a new raise.
import type { EngineLine } from './engine';
import { isValidRate } from './rateCard';
import type { AssessmentStatus, LineKind } from './types';

export interface LineEdit { lineKey: string; amount: number | null; reason?: string | null }
/** `id` is minted by the client once and kept, so an approval follows its own line (never a neighbour's after a removal). */
export interface ManualLine { id: string; label: string; amount: number; reason: string }
export interface RemovedLine { lineKey: string; reason: string }

/** Everything the CCE chose, stored as JSON beside the assessment. */
export interface AssessmentOptions {
  panelBeatingPanelIds: string[];
  /** markId → physical panel id (coarse zones, or a correction). */
  panelOverrides: Record<string, string>;
  lineEdits: LineEdit[];
  manualLines: ManualLine[];
  removedLines: RemovedLine[];
  /** lineKey → amount a manager approved. */
  approvedRaises: Record<string, number>;
  /** Last send-back note from the manager. */
  managerNote: string | null;
  /** Panels carrying logo stickers to remove (engine bands 1–6; more = price needed); null = none. */
  stickerPanels: number | null;
}

export const EMPTY_OPTIONS: AssessmentOptions = {
  panelBeatingPanelIds: [], panelOverrides: {}, lineEdits: [], manualLines: [], removedLines: [],
  approvedRaises: {}, managerNote: null, stickerPanels: null,
};

/** Pricing a "price needed" line above this needs a manager (D2); the server reads the live setting. */
export const DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD = 300;

export interface AdjustedLine extends EngineLine {
  /** Stable identity across saves (see lineKeyOf). */
  lineKey: string;
  engineAmount: number | null;
  adjustReason: string | null;
  raised: boolean;
  /** Raised and covered by a manager approval. */
  approved: boolean;
  manual: boolean;
}

export interface RemovedAdjustedLine extends AdjustedLine { removeReason: string }

export interface AdjustIssue { path: string; message: string }

export interface AdjustResult {
  lines: AdjustedLine[];
  removed: RemovedAdjustedLine[];
  issues: AdjustIssue[];
  /** Edit / removal keys that match no engine line any more (dropped, not stored). */
  droppedKeys: string[];
}

/** Kinds the engine emits at most once per assessment. */
const SINGLE_KINDS: ReadonlySet<LineKind> = new Set([
  'SCRATCH', 'DENT', 'PANEL_BEATING', 'WHOLE_CAR', 'STICKER', 'FUEL', 'FUEL_SURCHARGE', 'EV_CHARGE',
  'MILEAGE', 'CLEANING', 'WARNING_LIGHTS',
]);

/**
 * Line identity that survives a recompute: the kind for one-per-assessment
 * kinds (so a "lower the scratch package" edit survives a panel being added),
 * else the marks it covers, else the rate code (missing keys / accessories —
 * the label follows the editable rate label), else its label.
 */
export function lineKeyOf(line: Pick<EngineLine, 'kind' | 'label' | 'markIds'> & { code?: string | null }): string {
  if (SINGLE_KINDS.has(line.kind)) return line.kind;
  if (line.markIds.length > 0) return `${line.kind}:${[...line.markIds].sort().join(',')}`;
  if (line.code) return `${line.kind}:${line.code}`;
  return `${line.kind}:${line.label}`;
}

export const manualLineKey = (id: string): string => `manual:${id}`;

const clean = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim();
  return t === '' ? null : t;
};

function keyed(lines: readonly EngineLine[]): { key: string; line: EngineLine }[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const base = lineKeyOf(line);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { key: n === 0 ? base : `${base}#${n + 1}`, line };
  });
}

function editLine(
  key: string, line: EngineLine, edit: LineEdit | undefined, opts: AssessmentOptions, issues: AdjustIssue[], path: string,
  threshold: number,
): AdjustedLine {
  const base: AdjustedLine = {
    ...line, lineKey: key, engineAmount: line.amount, adjustReason: null, raised: false, approved: false, manual: false,
  };
  if (!edit || edit.amount === null) return base;
  if (!isValidRate(edit.amount)) {
    issues.push({ path, message: `${line.label}: amount must be 0–100,000 with at most 2 decimals` });
    return base;
  }
  const reason = clean(edit.reason);
  const engine = line.amount;
  const lowered = engine !== null && edit.amount < engine;
  const raised = engine === null ? edit.amount > threshold : edit.amount > engine;
  if (lowered && !reason) issues.push({ path, message: `${line.label}: give a reason for lowering the price` });
  if (raised && !reason) issues.push({ path, message: `${line.label}: give a reason for raising the price` });
  const approvedAt = opts.approvedRaises[key];
  return {
    ...base,
    amount: edit.amount,
    adjustReason: reason,
    raised,
    approved: raised && approvedAt !== undefined && edit.amount <= approvedAt,
  };
}

function manualLines(opts: AssessmentOptions, issues: AdjustIssue[]): AdjustedLine[] {
  return opts.manualLines.map((m, i) => {
    const path = `manualLines.${i}`;
    const amount = isValidRate(m.amount) ? m.amount : null;
    const raised = amount !== null && amount > 0;
    const key = manualLineKey(m.id);
    const approvedAt = opts.approvedRaises[key];
    const label = clean(m.label);
    const reason = clean(m.reason);
    if (!label) issues.push({ path, message: 'Manual line needs a description' });
    if (!reason) issues.push({ path, message: 'Manual line needs a reason' });
    if (!isValidRate(m.amount)) issues.push({ path, message: 'Manual amount must be 0–100,000 with at most 2 decimals' });
    return {
      kind: 'MANUAL', label: label ?? 'Manual charge', markIds: [], panelIds: [], quantity: 1,
      unitRate: null, amount,
      lineKey: key, engineAmount: null, adjustReason: reason,
      raised, approved: raised && approvedAt !== undefined && amount <= approvedAt, manual: true,
    };
  });
}

/**
 * Replay the CCE's edits, removals and manual lines on a fresh engine run.
 * `priceNeededThreshold`: pricing a "price needed" line above it is a raise.
 */
export function applyAdjustments(
  engineLines: readonly EngineLine[], opts: AssessmentOptions, priceNeededThreshold = DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD,
): AdjustResult {
  const issues: AdjustIssue[] = [];
  const edits = new Map(opts.lineEdits.map((e, i) => [e.lineKey, { e, i }]));
  const removals = new Map(opts.removedLines.map((r, i) => [r.lineKey, { r, i }]));
  const lines: AdjustedLine[] = [];
  const removed: RemovedAdjustedLine[] = [];
  const used = new Set<string>();
  for (const { key, line } of keyed(engineLines)) {
    const rem = removals.get(key);
    const ed = edits.get(key);
    if (rem || ed) used.add(key);
    if (rem) {
      const reason = clean(rem.r.reason);
      if (!reason) issues.push({ path: `removedLines.${rem.i}`, message: `${line.label}: give a reason for removing it` });
      removed.push({ ...editLine(key, line, undefined, opts, issues, '', priceNeededThreshold), removeReason: reason ?? '' });
      continue;
    }
    lines.push(editLine(key, line, ed?.e, opts, issues, `lineEdits.${ed?.i ?? 0}`, priceNeededThreshold));
  }
  const droppedKeys = [...new Set([...edits.keys(), ...removals.keys()])].filter((k) => !used.has(k));
  return { lines: [...lines, ...manualLines(opts, issues)], removed, issues, droppedKeys };
}

export interface AssessmentTotals { subtotal: number; gst: number; total: number; priceNeeded: boolean }

/** Totals in integer cents; "price needed" lines count as 0 and block signing. */
export function totalsOf(lines: readonly Pick<AdjustedLine, 'amount'>[], gstRate: number): AssessmentTotals {
  const cents = lines.reduce((sum, l) => sum + (l.amount === null ? 0 : Math.round(l.amount * 100)), 0);
  const gst = Math.round(cents * gstRate);
  return { subtotal: cents / 100, gst: gst / 100, total: (cents + gst) / 100, priceNeeded: lines.some((l) => l.amount === null) };
}

export const hasUnapprovedRaise = (lines: readonly Pick<AdjustedLine, 'raised' | 'approved'>[]): boolean =>
  lines.some((l) => l.raised && !l.approved);

/** Statuses the CCE may still edit. */
export const EDITABLE_STATUSES: ReadonlySet<AssessmentStatus> = new Set(['DRAFT', 'PENDING_MANAGER', 'READY']);

/**
 * Status after a save: an unapproved raise → PENDING_MANAGER; otherwise
 * PENDING_MANAGER falls back to DRAFT, and a READY assessment that actually
 * changed goes back to DRAFT (the CCE marks it ready again).
 */
export function statusAfterSave(current: AssessmentStatus, unapprovedRaise: boolean, changed: boolean): AssessmentStatus {
  if (unapprovedRaise) return 'PENDING_MANAGER';
  if (current === 'PENDING_MANAGER') return 'DRAFT';
  if (current === 'READY' && changed) return 'DRAFT';
  return current;
}

/**
 * Signing (M4) needs every line priced, no raise waiting for a manager and
 * every broad (coarse) mark assigned to a panel — else it is silently unbilled.
 */
export function canSign(
  status: AssessmentStatus, lines: readonly Pick<AdjustedLine, 'amount' | 'raised' | 'approved'>[], coarseMarkIds: readonly string[] = [],
): boolean {
  return (status === 'DRAFT' || status === 'READY')
    && coarseMarkIds.length === 0
    && lines.length > 0
    && lines.every((l) => l.amount !== null)
    && !hasUnapprovedRaise(lines);
}
