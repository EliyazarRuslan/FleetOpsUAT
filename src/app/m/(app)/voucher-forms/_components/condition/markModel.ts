// Pure presentation model for condition marks on the mobile diagram (plan
// Tasks 3.1–3.2). Wording lives here so the canvas, the list and the sheet
// always describe a mark the same way.
import type { MarkInput } from '@/lib/vehicleCondition/schemas';
import type { DamageType, DiagramType, DiagramView, MarkStatus, Severity } from '@/lib/vehicleCondition/types';
import { resolveZone } from '@/lib/vehicleCondition/diagrams';

/** A mark as the UI holds it: the wire shape plus where it came from. */
export interface MarkView extends MarkInput {
  /** Recorded at check-out (the baseline) — shown muted; only Still there / Repaired. */
  fromBaseline?: boolean;
}

export const VIEW_LABEL: Readonly<Record<DiagramView, string>> = {
  TOP: 'Top',
  FRONT: 'Front',
  REAR: 'Rear',
  LEFT: 'Left',
  RIGHT: 'Right',
  INTERIOR: 'Interior',
};

export const DAMAGE_LABEL: Readonly<Record<DamageType, string>> = {
  SCRATCH: 'Scratch',
  DENT: 'Dent',
  CRACK: 'Crack',
  CHIP: 'Chip',
  STAIN: 'Stain',
  TEAR: 'Tear',
  MISSING: 'Missing',
  OTHER: 'Other',
};

export const SEVERITY_LABEL: Readonly<Record<Severity, string>> = { MINOR: 'Minor', MAJOR: 'Major' };

export const STATUS_LABEL: Readonly<Record<MarkStatus, string>> = {
  NEW: 'New',
  PRE_EXISTING: 'Already there',
  RESOLVED: 'Repaired',
};

/** Visual state of a pin — drives colour classes, never colour alone (glyph + label too). */
export type PinTone = 'minor' | 'major' | 'existing' | 'resolved';

export function pinTone(mark: Pick<MarkView, 'status' | 'severity'>): PinTone {
  if (mark.status === 'RESOLVED') return 'resolved';
  if (mark.status === 'PRE_EXISTING') return 'existing';
  return mark.severity === 'MAJOR' ? 'major' : 'minor';
}

/** Pin face classes per tone — semantic tokens only. */
export const PIN_TONE_CLASS: Readonly<Record<PinTone, string>> = {
  minor: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--color-warning)]',
  major: 'bg-[var(--color-danger)] text-white border-[var(--status-danger-fg)]',
  existing: 'bg-[var(--color-neutral-200)] text-[var(--color-neutral-600)] border-[var(--color-neutral-400)]',
  resolved: 'bg-white text-[var(--color-neutral-500)] border-dashed border-[var(--color-neutral-400)] line-through',
};

/** 1-based number of each mark: creation order across every view. */
export function markNumbers(marks: readonly Pick<MarkView, 'id'>[]): ReadonlyMap<string, number> {
  return new Map(marks.map((m, i) => [m.id, i + 1]));
}

export function viewCounts(marks: readonly Pick<MarkView, 'view'>[]): Readonly<Record<DiagramView, number>> {
  const counts: Record<DiagramView, number> = { TOP: 0, FRONT: 0, REAR: 0, LEFT: 0, RIGHT: 0, INTERIOR: 0 };
  for (const m of marks) counts[m.view] += 1;
  return counts;
}

export function zoneLabel(diagramType: DiagramType, mark: Pick<MarkView, 'view' | 'x' | 'y'>): string {
  return resolveZone(diagramType, mark.view, mark.x, mark.y).label;
}

export function zoneId(diagramType: DiagramType, mark: Pick<MarkView, 'view' | 'x' | 'y'>): string {
  return resolveZone(diagramType, mark.view, mark.x, mark.y).id;
}

/** "3 · Front door (L) · Dent · Major" (+ " · Repaired" / " · Already there"). */
export function markSummary(diagramType: DiagramType, mark: MarkView, n: number): string {
  const parts = [String(n), zoneLabel(diagramType, mark), DAMAGE_LABEL[mark.damageType], SEVERITY_LABEL[mark.severity]];
  if (mark.status !== 'NEW') parts.push(STATUS_LABEL[mark.status]);
  return parts.join(' · ');
}

/** Clamp to the diagram and round to the wire precision (4 dp). */
export function clampUnit(n: number): number {
  const c = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
  return Math.round(c * 10_000) / 10_000;
}
