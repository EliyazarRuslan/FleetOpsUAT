// Display helpers for damage assessments — pure, so the list and drawer agree.
import type { StatusTone } from '@/components/ui/StatusBadge';
import type { AdjustedLine } from '@/lib/damageBilling/adjustments';
import { bodyPanelsFor, panelForLabel, panelLabel } from '@/lib/damageBilling/panels';
import type { LineKind } from '@/lib/damageBilling/types';
import { walkaroundAngleLabel } from '@/lib/damageBilling/walkaround';
import { formatCurrency } from '@/lib/utils';
import type { CheckMark, CheckPhoto } from '../types';
import type { AssessListRow, AssessmentMark, AssessmentStatus, AssessmentView, EvidencePhoto } from './types';

/** Drawer heading id (aria-labelledby). */
export const ASSESSMENT_TITLE_ID = 'damage-assessment-title';

export const STATUS_LABEL: Record<AssessmentStatus, string> = {
  DRAFT: 'Draft',
  PENDING_MANAGER: 'Needs manager',
  READY: 'Ready to sign',
  SENT: 'Sent',
  ACCEPTED: 'Accepted',
  DISPUTED: 'Disputed',
  WAIVED: 'Waived',
  NO_CHARGE: 'No charge',
};

export const STATUS_TONE: Record<AssessmentStatus, StatusTone> = {
  DRAFT: 'neutral',
  PENDING_MANAGER: 'warning',
  READY: 'info',
  SENT: 'info',
  ACCEPTED: 'success',
  DISPUTED: 'danger',
  WAIVED: 'neutral',
  NO_CHARGE: 'neutral',
};

/** "SGD 1,234.50" — the finance screens' money format; "—" when unknown. */
export const money = (n: number | null | undefined): string => (n == null ? '—' : formatCurrency(n));

/** "2 new marks · −2/8 fuel · Dirty · Missing items" — what put the check-in on the list. */
export function billableSummary(r: AssessListRow): string {
  const parts = [
    r.newMarks > 0 ? `${r.newMarks} new mark${r.newMarks === 1 ? '' : 's'}` : '',
    r.fuelShortfallEighths != null && r.fuelShortfallEighths > 0 ? `−${r.fuelShortfallEighths}/8 fuel` : '',
    r.evShortfallPct != null && r.evShortfallPct > 0 ? `−${r.evShortfallPct}% battery` : '',
    r.dirty ? 'Dirty' : '',
    r.missingItems ? 'Missing items' : '',
    r.warningLights ? 'Warning lights' : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Mileage only';
}

// ---------------------------------------------------------------- lines

export type LineGroupId = 'bodywork' | 'quotes' | 'damage' | 'energy' | 'items' | 'manual';

const GROUP_OF: Record<LineKind, LineGroupId> = {
  SCRATCH: 'bodywork', DENT: 'bodywork', PANEL_BEATING: 'bodywork', WHOLE_CAR: 'bodywork', STICKER: 'bodywork',
  WORKSHOP_QUOTE: 'quotes', MANUAL: 'damage',
  FUEL: 'energy', FUEL_SURCHARGE: 'energy', EV_CHARGE: 'energy', MILEAGE: 'energy',
  CLEANING: 'items', KEYS: 'items', ACCESSORY: 'items', WARNING_LIGHTS: 'items',
};

const GROUPS: readonly { id: LineGroupId; title: string }[] = [
  { id: 'bodywork', title: 'Bodywork' },
  { id: 'quotes', title: 'Workshop quotes' },
  { id: 'damage', title: 'Other damage' },
  { id: 'energy', title: 'Fuel, charging and mileage' },
  { id: 'items', title: 'Cleaning, keys and accessories' },
  { id: 'manual', title: 'Manual charges' },
];

const groupOf = (l: AdjustedLine): LineGroupId => (l.manual ? 'manual' : GROUP_OF[l.kind]);

/** Lines grouped by repair type, in display order; empty groups dropped. */
export function groupLines(lines: readonly AdjustedLine[]): { id: LineGroupId; title: string; lines: AdjustedLine[] }[] {
  return GROUPS.map((g) => ({ ...g, lines: lines.filter((l) => groupOf(l) === g.id) })).filter((g) => g.lines.length > 0);
}

/** 1-based mark numbers shared by the diagram, photos and line refs. */
export const markNumbers = (marks: readonly AssessmentMark[]): Map<string, number> => new Map(marks.map((m, i) => [m.id, i + 1]));

/** "Marks 2, 3" — the photo refs for a line. */
export function markRefs(markIds: readonly string[], numbers: ReadonlyMap<string, number>): string | null {
  const ns = markIds.map((id) => numbers.get(id)).filter((n): n is number => n !== undefined).sort((a, b) => a - b);
  if (ns.length === 0) return null;
  return `${ns.length === 1 ? 'Mark' : 'Marks'} ${ns.join(', ')}`;
}

export function photoCaption(p: Pick<EvidencePhoto, 'markId' | 'kind' | 'angle'>, numbers: ReadonlyMap<string, number>): string {
  if (p.markId && numbers.has(p.markId)) return `Mark ${numbers.get(p.markId)}`;
  if (p.kind === 'WALKAROUND') return p.angle ? `Walk-around · ${walkaroundAngleLabel(p.angle)}` : 'Walk-around';
  return 'Photo';
}

// ---------------------------------------------------------------- panels

const DENTS: ReadonlySet<string> = new Set(['DENT', 'CRACK']);

function panelOfMark(v: AssessmentView, m: AssessmentMark, overrides: Readonly<Record<string, string>>): string | null {
  const override = overrides[m.id];
  if (override && panelLabel(v.inputs.diagramType, override)) return override;
  const hit = panelForLabel(v.inputs.diagramType, m.zoneLabel, m.view);
  return hit.kind === 'BODY_PANEL' ? hit.panelId ?? null : null;
}

/** Body panels with a dent (or a crack, priced as a dent) — the panel-beating toggles. */
export function dentedPanelsOf(v: AssessmentView, overrides: Readonly<Record<string, string>>): { panelId: string; label: string }[] {
  const ids = new Set(v.inputs.marks.filter((m) => DENTS.has(m.damageType)).map((m) => panelOfMark(v, m, overrides)));
  return [...ids]
    .filter((id): id is string => id !== null)
    .map((panelId) => ({ panelId, label: panelLabel(v.inputs.diagramType, panelId) ?? panelId }));
}

/** Marks that need (or were given) a panel: coarse zones the engine cannot price. */
export function pickerMarksOf(v: AssessmentView, overrides: Readonly<Record<string, string>>): AssessmentMark[] {
  const ids = new Set([...v.recomputed.coarseMarkIds, ...Object.keys(overrides)]);
  return v.inputs.marks.filter((m) => ids.has(m.id));
}

/** Why signing / marking ready is blocked by broad marks with no panel (saved state), or null. */
export function coarseBlockReason(v: AssessmentView): string | null {
  const ids = v.recomputed.coarseMarkIds;
  if (ids.length === 0) return null;
  const numbers = markNumbers(v.inputs.marks);
  const n = ids.map((id) => numbers.get(id)).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
  return `Choose the panel for ${n.length === 1 ? `mark ${n[0]}` : `marks ${n.join(', ')}`} first — broad marks are not billed until then`;
}

/** Broad (coarse) marks the server could not price that still have no panel in the draft (fix #1). */
export function unassignedCoarseMarks(v: AssessmentView, overrides: Readonly<Record<string, string>>): AssessmentMark[] {
  const ids = new Set(v.recomputed.coarseMarkIds.filter((id) => !overrides[id]));
  return v.inputs.marks.filter((m) => ids.has(m.id));
}

export const panelOptionsOf = (v: AssessmentView): { value: string; label: string }[] =>
  bodyPanelsFor(v.inputs.diagramType).map((p) => ({ value: p.panelId, label: p.panelLabel }));

/** Assessment marks (all NEW) in the shape the shared read-only diagram draws. */
export const checkMarksOf = (marks: readonly AssessmentMark[]): CheckMark[] =>
  marks.map((m) => ({ id: m.id, view: m.view, x: m.x, y: m.y, zone: m.zoneLabel || null, damageType: m.damageType, severity: m.severity, note: m.note, status: 'NEW' }));

export const checkPhotosOf = (photos: readonly EvidencePhoto[]): CheckPhoto[] => photos.map((p) => ({ ...p, originalHref: null }));
