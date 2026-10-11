// View helpers for the Recoveries case list: badge tones, the SRT pool
// stage, the client-side search/stage filter and column visibility.

import { visibleColumns, type ColumnVisibility } from '@/components/ui/table';
import type { SemanticTone } from '@/components/ui/statusTones';
import { statusLabel } from '@/lib/status/statusTone';
import type { BreakdownCase } from './types';

/** Red for urgent/critical, amber for high, neutral otherwise. */
export function urgencyTone(urgency: string | null, severity: string): SemanticTone {
  if (urgency === 'URGENT' || severity === 'CRITICAL') return 'danger';
  if (severity === 'HIGH') return 'warning';
  return 'neutral';
}

/** "URGENT" → "Urgent", "NON_URGENT" → "Non urgent"; severity when unset. */
export function urgencyLabel(urgency: string | null, severity: string): string {
  return statusLabel(urgency || severity);
}

/** Severity only adds information when it differs from the urgency. */
export function severityNote(urgency: string | null, severity: string): string | null {
  return urgency && urgency !== severity ? `Severity: ${severity.toLowerCase()}` : null;
}

export function incidentTone(type: string | null): SemanticTone {
  if (type === 'ACCIDENT') return 'warning';
  if (type === 'BREAKDOWN') return 'danger';
  return 'neutral';
}

export function incidentTypeLabel(type: string | null): string {
  if (type === 'ACCIDENT') return 'Accident';
  if (type === 'BREAKDOWN') return 'Breakdown';
  return '—';
}

/** Where an open case sits in the SRT shared pool. */
export type SrtStage = 'UNCLAIMED' | 'DISPATCHED' | 'ONSITE' | 'RECOVERED';

const STAGE_META: Record<SrtStage, { label: string; tone: SemanticTone }> = {
  UNCLAIMED: { label: 'Unclaimed', tone: 'warning' },
  DISPATCHED: { label: 'Dispatched', tone: 'neutral' },
  ONSITE: { label: 'On site', tone: 'info' },
  RECOVERED: { label: 'Recovered', tone: 'success' },
};

export const SRT_STAGES = Object.keys(STAGE_META) as SrtStage[];

export function srtStage(c: Pick<BreakdownCase, 'holderName' | 'recoveryStatus'>): SrtStage {
  if (!c.holderName?.trim()) return 'UNCLAIMED';
  const lifecycle = (c.recoveryStatus ?? '').toUpperCase();
  if (lifecycle === 'RECOVERED' || lifecycle === 'ONSITE') return lifecycle;
  return 'DISPATCHED';
}

export function srtStageMeta(stage: SrtStage): { label: string; tone: SemanticTone } {
  return STAGE_META[stage];
}

/** Status filter options: every open case, or one pool stage. */
export const STAGE_FILTER_OPTIONS = [
  { value: '', label: 'All open cases' },
  ...SRT_STAGES.map((s) => ({ value: s, label: STAGE_META[s].label })),
];

/** Case-insensitive match on plate, customer, reporter and SRT holder. */
export function matchesSearch(c: BreakdownCase, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [c.vehicle.vehicleNumber, c.customerName, c.reportedByUser?.fullName, c.holderName]
    .some((v) => (v ?? '').toLowerCase().includes(q));
}

export function filterOpenCases(cases: BreakdownCase[], query: string, stage: string): BreakdownCase[] {
  return cases.filter((c) => matchesSearch(c, query) && (!stage || srtStage(c) === stage));
}

export type CaseColumnKey =
  | 'vehicle' | 'category' | 'urgency' | 'customer' | 'location'
  | 'reported' | 'summary' | 'workshop' | 'cce' | 'srt' | 'actions';

export interface CaseColumn extends ColumnVisibility<BreakdownCase> {
  key: CaseColumnKey;
  header: string;
  /** Extra th/td classes (responsive visibility, alignment). */
  className?: string;
}

/** CCE on the case, else the vehicle's CCE owner (both free-text names). */
export function caseCce(c: BreakdownCase): string {
  return c.assignedCce || c.vehicle.cceOwner || '';
}

const categoryValue = (c: BreakdownCase) => `${incidentTypeLabel(c.incidentType)}${c.towRequired ? ' · Tow' : ''}`;
const urgencyValue = (c: BreakdownCase) => urgencyLabel(c.urgency, c.severity);

// Width tiers, so the table fits its card from 1024px up (sidebar = 240px).
// Every column hidden at a width has its value in the expanded row there
// (RecoveryCaseDetail → CaseFacts uses the matching `*_FACT` class).
export const XL_COL = 'hidden xl:table-cell';
export const WIDE_COL = 'hidden min-[1920px]:table-cell';
export const CCE_COL = 'hidden min-[1400px]:table-cell';
/** Expanded-row fact classes: shown exactly where the column above is hidden. */
export const XL_FACT = 'xl:hidden';
export const WIDE_FACT = 'min-[1920px]:hidden';
export const CCE_FACT = 'min-[1400px]:hidden';

export const CASE_COLUMNS: CaseColumn[] = [
  { key: 'vehicle', header: 'Vehicle' },
  { key: 'category', header: 'Category', value: categoryValue, hideWhenUniform: true },
  { key: 'urgency', header: 'Urgency', value: urgencyValue, hideWhenUniform: true },
  // Phone sits under the customer name.
  { key: 'customer', header: 'Customer' },
  // Below 1920px the location stacks under the summary (and below xl, both move to the expanded row).
  { key: 'location', header: 'Location', className: WIDE_COL },
  { key: 'reported', header: 'Reported' },
  { key: 'summary', header: 'Summary', className: XL_COL },
  { key: 'workshop', header: 'Workshop', className: WIDE_COL, value: (c) => c.workshopName, hideWhenEmpty: true },
  { key: 'cce', header: 'CCE', className: CCE_COL, value: caseCce, hideWhenEmpty: true },
  { key: 'srt', header: 'SRT' },
  { key: 'actions', header: 'Actions', className: 'text-right' },
];

export interface CaseColumnLayout {
  columns: CaseColumn[];
  showCategory: boolean;
  showUrgency: boolean;
  /** "Breakdown · Non urgent" when those columns are hidden as uniform. */
  uniformNote: string;
  /** Both badge columns show: below 1920px the urgency stacks under the category. */
  stackUrgency: boolean;
}

/** Columns for these rows; a uniform Category/Urgency hides and is named once instead. */
export function caseColumnLayout(rows: BreakdownCase[]): CaseColumnLayout {
  const visible = visibleColumns(CASE_COLUMNS, rows);
  const keys = new Set(visible.map((c) => c.key));
  const showCategory = keys.has('category');
  const showUrgency = keys.has('urgency');
  const stackUrgency = showCategory && showUrgency;
  const columns = stackUrgency
    ? visible.map((c) => (c.key === 'urgency' ? { ...c, className: WIDE_COL } : c))
    : visible;
  const first = rows[0];
  const parts = first
    ? [!showCategory && categoryValue(first), !showUrgency && urgencyValue(first)].filter(Boolean)
    : [];
  return { columns, showCategory, showUrgency, uniformNote: parts.join(' · '), stackUrgency };
}

/** The pinned Vehicle column; callers pair it with an opaque background. */
export const STICKY_FIRST = 'sticky left-0 z-10 border-r border-[var(--color-warm-border)]';
