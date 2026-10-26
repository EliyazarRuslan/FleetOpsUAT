// Zone label → physical panel map (spec 2026-10-26 §6.1). Pure, derived from
// the diagram registry so label edits stay in sync: marks store the zone
// LABEL; zone ids are already stable across views (bonnet on FRONT/LEFT/TOP
// share id `bonnet`) and mirrored (-l/-r), so the panel id IS the zone id.
import { DIAGRAMS, FALLBACK_ZONES } from '@/lib/vehicleCondition/diagrams';
import { DIAGRAM_TYPES, DIAGRAM_VIEWS, type DiagramType, type DiagramView } from '@/lib/vehicleCondition/types';

export type ZoneKind = 'BODY_PANEL' | 'NON_PANEL' | 'COARSE';
export type NonPanelGroup = 'GLASS' | 'LAMP' | 'MIRROR' | 'GRILLE' | 'PLATE' | 'WHEEL' | 'INTERIOR';

export interface ZoneClass {
  kind: ZoneKind;
  group?: NonPanelGroup;
}

export interface PanelLookup extends ZoneClass {
  /** Diagram zone id; null when the label matches no zone of that view. */
  zoneId: string | null;
  /** Physical panel id — BODY_PANEL only. */
  panelId?: string;
  panelLabel?: string;
}

const BODY_PANEL_IDS: ReadonlySet<string> = new Set([
  'bonnet', 'roof', 'front-bumper', 'rear-bumper', 'boot', 'tailgate', 'rear-doors', 'cargo-bed',
]);
/** Sided body panels: base name, each with -l and -r. */
const SIDED_BODY_PANELS = ['front-wing', 'front-door', 'rear-door', 'rear-quarter', 'side-skirt', 'sliding-door', 'cargo-panel', 'bed-side'];

const NON_PANEL_RULES: readonly (readonly [RegExp, NonPanelGroup])[] = [
  [/^(windscreen|rear-windscreen|windows-[lr])$/, 'GLASS'],
  [/^(headlamp|tail-lamp)-[lr]$/, 'LAMP'],
  [/^side-mirror-[lr]$/, 'MIRROR'],
  [/^grille$/, 'GRILLE'],
  [/^number-plate$/, 'PLATE'],
  [/^(front|rear)-wheel-[lr]$/, 'WHEEL'],
];

/** Zones too broad to price: CCE assigns a panel first. Includes the exterior fallback zones. */
const COARSE_PATTERN = /^(side-[lr]|(front|middle|rear)-section-[lr]|front-panel|rear-panel|front-top|rear-top|top|front|rear|left-side|right-side)$/;

function isBodyPanelId(id: string): boolean {
  if (BODY_PANEL_IDS.has(id)) return true;
  const m = /^(.*)-[lr]$/.exec(id);
  return m !== null && SIDED_BODY_PANELS.includes(m[1]);
}

/** Classify a zone id in a view; null = not covered (treated as COARSE by lookups). */
export function classifyZoneId(view: DiagramView, zoneId: string): ZoneClass | null {
  if (view === 'INTERIOR') return { kind: 'NON_PANEL', group: 'INTERIOR' };
  if (isBodyPanelId(zoneId)) return { kind: 'BODY_PANEL' };
  const hit = NON_PANEL_RULES.find(([re]) => re.test(zoneId));
  if (hit) return { kind: 'NON_PANEL', group: hit[1] };
  if (COARSE_PATTERN.test(zoneId)) return { kind: 'COARSE' };
  return null;
}

const norm = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/** Views whose labels name a panel, in preference order for its display label. */
const LABEL_VIEW_ORDER: readonly DiagramView[] = ['LEFT', 'RIGHT', 'FRONT', 'REAR', 'TOP'];

interface TypeIndex {
  /** `${view}|${normalised label}` → zone id */
  byLabel: ReadonlyMap<string, string>;
  /** panel id → display label */
  panelLabels: ReadonlyMap<string, string>;
  /** panel id → every exterior {view, label} it appears under */
  panelViews: ReadonlyMap<string, readonly { view: DiagramView; label: string }[]>;
}

function buildIndex(type: DiagramType): TypeIndex {
  const byLabel = new Map<string, string>();
  for (const view of DIAGRAM_VIEWS) {
    const fb = FALLBACK_ZONES[view];
    byLabel.set(`${view}|${norm(fb.label)}`, fb.id);
    // Drawn zones win over the fallback on a label collision.
    for (const z of DIAGRAMS[type].views[view].zones) byLabel.set(`${view}|${norm(z.label)}`, z.id);
  }
  const panelLabels = new Map<string, string>();
  const panelViews = new Map<string, { view: DiagramView; label: string }[]>();
  for (const view of LABEL_VIEW_ORDER) {
    for (const z of DIAGRAMS[type].views[view].zones) {
      if (classifyZoneId(view, z.id)?.kind !== 'BODY_PANEL') continue;
      if (!panelLabels.has(z.id)) panelLabels.set(z.id, z.label);
      panelViews.set(z.id, [...(panelViews.get(z.id) ?? []), { view, label: z.label }]);
    }
  }
  return { byLabel, panelLabels, panelViews };
}

const INDEX: Readonly<Record<DiagramType, TypeIndex>> = Object.fromEntries(
  DIAGRAM_TYPES.map((t) => [t, buildIndex(t)]),
) as Record<DiagramType, TypeIndex>;

const indexFor = (type: DiagramType): TypeIndex => INDEX[type] ?? INDEX.GENERIC;

/**
 * Resolve a stored mark label on a view to its panel classification. The view
 * is required: labels repeat with different meaning (CAR "Boot" on TOP is the
 * boot lid, on INTERIOR the boot space). Unknown labels are COARSE.
 */
export function panelForLabel(type: DiagramType, label: string, view: DiagramView): PanelLookup {
  const idx = indexFor(type);
  const zoneId = idx.byLabel.get(`${view}|${norm(label)}`) ?? null;
  if (zoneId === null) return { kind: 'COARSE', zoneId: null };
  const cls = classifyZoneId(view, zoneId) ?? { kind: 'COARSE' };
  if (cls.kind !== 'BODY_PANEL') return { ...cls, zoneId };
  return { kind: 'BODY_PANEL', zoneId, panelId: zoneId, panelLabel: idx.panelLabels.get(zoneId) ?? label };
}

export function isBodyPanel(type: DiagramType, panelId: string): boolean {
  return indexFor(type).panelLabels.has(panelId);
}

/** Display label of a physical panel, or null when it is not a body panel of the type. */
export function panelLabel(type: DiagramType, panelId: string): string | null {
  return indexFor(type).panelLabels.get(panelId) ?? null;
}

/** Reverse lookup: every exterior view + label a panel appears under. */
export function labelsForPanel(type: DiagramType, panelId: string): { view: DiagramView; label: string }[] {
  return [...(indexFor(type).panelViews.get(panelId) ?? [])];
}

/** All body panels of a diagram type (for the CCE's coarse-mark panel picker). */
export function bodyPanelsFor(type: DiagramType): { panelId: string; panelLabel: string }[] {
  return [...indexFor(type).panelLabels].map(([panelId, label]) => ({ panelId, panelLabel: label }));
}
