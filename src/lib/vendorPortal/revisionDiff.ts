// Line-by-line diff between two vendor revisions (spec §16 "Revision diff for
// approvers"): approvers see what changed instead of re-reading the quote.
// Pure; inputs are never mutated.
//
// Matching, in order:
//   1. same item type + same normalised description (duplicates pair in order)
//   2. same normalised description, different item type → an itemType change
//   3. leftovers at the same position → a rename (description) and/or changes
// Anything still unmatched is removed (prev) or added (next).
import { z } from 'zod';
import { round2 } from './totals';

export interface DiffLine {
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice?: number;
}

export interface RevisionSide {
  lines: readonly DiffLine[];
  subtotal: number;
}

export type DiffField = 'quantity' | 'unitPrice' | 'itemType' | 'description';

export interface DiffChange {
  description: string;
  itemType: string;
  field: DiffField;
  from: number | string;
  to: number | string;
}

export interface RevisionDiff {
  added: DiffLine[];
  removed: DiffLine[];
  changed: DiffChange[];
  subtotalDelta: number;
}

export const normaliseDescription = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();

const keyOf = (l: DiffLine) => `${l.itemType.toLowerCase()}\u0000${normaliseDescription(l.description)}`;

type Pair = [prevIndex: number, nextIndex: number];

/** Pair unmatched lines whose keys are equal, first-come first-served. */
function pairBy(
  prev: readonly DiffLine[], next: readonly DiffLine[],
  usedPrev: ReadonlySet<number>, usedNext: ReadonlySet<number>,
  key: (l: DiffLine) => string,
): Pair[] {
  const queues = new Map<string, number[]>();
  next.forEach((l, j) => {
    if (!usedNext.has(j)) queues.set(key(l), [...(queues.get(key(l)) ?? []), j]);
  });
  const pairs: Pair[] = [];
  const taken = new Set<number>();
  prev.forEach((l, i) => {
    if (usedPrev.has(i)) return;
    const j = (queues.get(key(l)) ?? []).find((k) => !taken.has(k));
    if (j === undefined) return;
    taken.add(j);
    pairs.push([i, j]);
  });
  return pairs;
}

function changesOf(a: DiffLine, b: DiffLine): DiffChange[] {
  const base = { description: b.description, itemType: b.itemType };
  const out: DiffChange[] = [];
  if (normaliseDescription(a.description) !== normaliseDescription(b.description)) {
    out.push({ ...base, field: 'description', from: a.description, to: b.description });
  }
  if (a.itemType.toLowerCase() !== b.itemType.toLowerCase()) {
    out.push({ ...base, field: 'itemType', from: a.itemType, to: b.itemType });
  }
  if (Math.round(a.quantity * 100) !== Math.round(b.quantity * 100)) {
    out.push({ ...base, field: 'quantity', from: a.quantity, to: b.quantity });
  }
  if (Math.round(a.unitPrice * 100) !== Math.round(b.unitPrice * 100)) {
    out.push({ ...base, field: 'unitPrice', from: a.unitPrice, to: b.unitPrice });
  }
  return out;
}

export function diffRevisions(prev: RevisionSide, next: RevisionSide): RevisionDiff {
  const usedPrev = new Set<number>();
  const usedNext = new Set<number>();
  const pairs: Pair[] = [];
  const take = (found: Pair[]) => {
    for (const [i, j] of found) {
      usedPrev.add(i);
      usedNext.add(j);
      pairs.push([i, j]);
    }
  };
  take(pairBy(prev.lines, next.lines, usedPrev, usedNext, keyOf));
  take(pairBy(prev.lines, next.lines, usedPrev, usedNext, (l) => normaliseDescription(l.description)));
  take(
    prev.lines
      .map((_, i): Pair => [i, i])
      .filter(([i, j]) => !usedPrev.has(i) && j < next.lines.length && !usedNext.has(j)),
  );

  const changed = [...pairs]
    .sort((x, y) => x[1] - y[1])
    .flatMap(([i, j]) => changesOf(prev.lines[i], next.lines[j]));
  return {
    added: next.lines.filter((_, j) => !usedNext.has(j)).map((l) => ({ ...l })),
    removed: prev.lines.filter((_, i) => !usedPrev.has(i)).map((l) => ({ ...l })),
    changed,
    subtotalDelta: round2(next.subtotal - prev.subtotal),
  };
}

const snapshotSchema = z.object({
  lines: z.array(z.object({
    itemType: z.string(),
    description: z.string(),
    quantity: z.number().finite(),
    unitPrice: z.number().finite(),
    totalPrice: z.number().finite().optional(),
  })).max(200),
  subtotal: z.number().finite(),
});

/** quotation_revisions.snapshot_json → a diff side, or null when absent / malformed. */
export function parseRevisionSnapshot(raw: unknown): RevisionSide | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success
      ? {
        subtotal: parsed.data.subtotal,
        lines: parsed.data.lines.map(({ itemType, description, quantity, unitPrice, totalPrice }) => ({
          itemType, description, quantity, unitPrice, ...(totalPrice === undefined ? {} : { totalPrice }),
        })),
      }
      : null;
  } catch {
    return null;
  }
}
