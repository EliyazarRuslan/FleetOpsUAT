/**
 * Pre-open Stage 1 → derived prep actions (spec 2026-11-02 §5). Pure: no I/O and
 * no clock reads — callers pass `now` and the tyre settings.
 *
 * `fieldRef` is the stable identity of a derived action (unique per check in
 * `fc_preopen_actions`), so the formats below are frozen once released:
 *   mark:panel:<panelId> · mark:zone:<view>:<zoneId> · mark:coarse
 *   field:<section>.<field> · tyre:<wheel>:<flag> · item:<n>
 */
import { panelForLabel } from '@/lib/damageBilling/panels';
import type { DiagramType, DiagramView } from '@/lib/vehicleCondition/types';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherField, VoucherFieldValue, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { ALL_WHEELS, WHEEL_LABEL, tyreFlags, type TyreFlag, type Wheel } from './tyres';
import { ACTION_CATEGORIES, LABEL_MAX, LEGAL_TREAD_MM, type ActionCategory } from './types';

export interface DeriveMark {
  id: string;
  view: DiagramView;
  /** Stored zone label of the mark; null when it was never placed on a zone. */
  zone: string | null;
  damageType: string;
  status: string;
}

export interface DeriveInput {
  formData: VoucherFormData;
  diagramType: DiagramType;
  marks: readonly DeriveMark[];
  now: Date;
  settings: { tyreMaxAgeYears: number; treadReplaceMm: number };
}

export interface DerivedAction {
  fieldRef: string;
  category: ActionCategory;
  label: string;
  markIds: string[];
  sort: number;
}

type Draft = Omit<DerivedAction, 'sort'>;

const SEP = ' — ';
const COARSE_LABEL = 'General area (no panel)';
const TYRES_SECTION = 'tyres';
const ITEMS_SECTION = 'action-items';
const ITEM_KEY = /^item(\d+)$/;

function asText(value: VoucherFieldValue | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** Single-line label within LABEL_MAX. */
const clip = (label: string): string => label.replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX).trim();

/** `NEEDS_CLEANING` → `needs cleaning`. */
const humanize = (code: string): string => code.toLowerCase().replace(/_/g, ' ');

// ---------------------------------------------------------------- marks

interface MarkGroup {
  fieldRef: string;
  label: string;
  markIds: string[];
  types: string[];
}

type MarkGroups = ReadonlyMap<string, MarkGroup>;

function markKey(type: DiagramType, m: DeriveMark): { rank: number; fieldRef: string; label: string } {
  const hit = m.zone === null ? null : panelForLabel(type, m.zone, m.view);
  if (hit?.kind === 'BODY_PANEL' && hit.panelId) {
    return { rank: 0, fieldRef: `mark:panel:${hit.panelId}`, label: hit.panelLabel ?? m.zone ?? hit.panelId };
  }
  if (hit?.kind === 'NON_PANEL' && hit.zoneId) {
    return { rank: 1, fieldRef: `mark:zone:${m.view}:${hit.zoneId}`, label: m.zone?.trim() || hit.zoneId };
  }
  return { rank: 2, fieldRef: 'mark:coarse', label: COARSE_LABEL };
}

function addMark(groups: MarkGroups, k: { fieldRef: string; label: string }, m: DeriveMark): MarkGroups {
  const prev = groups.get(k.fieldRef) ?? { ...k, markIds: [], types: [] };
  const type = humanize(m.damageType);
  const next: MarkGroup = {
    ...prev,
    markIds: [...prev.markIds, m.id],
    types: prev.types.includes(type) ? prev.types : [...prev.types, type],
  };
  return new Map(groups).set(k.fieldRef, next);
}

/** NEW marks grouped by panel / non-panel zone / coarse, in that order. */
function markActions(input: DeriveInput): Draft[] {
  const buckets: MarkGroups[] = [new Map(), new Map(), new Map()];
  const filled = input.marks
    .filter((m) => m.status === 'NEW')
    .reduce((acc, m) => {
      const k = markKey(input.diagramType, m);
      return acc.map((g, i) => (i === k.rank ? addMark(g, k, m) : g));
    }, buckets);
  return filled.flatMap((g) => [...g.values()]).map((g) => ({
    category: 'BODYWORK',
    fieldRef: g.fieldRef,
    label: clip(`${g.label}${SEP}${g.markIds.length} mark${g.markIds.length === 1 ? '' : 's'} (${g.types.join(', ')})`),
    markIds: g.markIds,
  }));
}

// ---------------------------------------------------------------- form fields

interface AnswerRule {
  category: ActionCategory;
  /** Phrase appended to the field label; null = the label alone says it. */
  phrase: (code: string) => string | null;
}

const SECTION_RULES: Readonly<Record<string, Readonly<Record<string, AnswerRule>>>> = {
  bodywork: { YES: { category: 'BODYWORK', phrase: () => null } },
  interior: {
    NEEDS_CLEANING: { category: 'INTERIOR', phrase: humanize },
    NEEDS_REFURB: { category: 'INTERIOR', phrase: humanize },
    NEEDS_TREATMENT: { category: 'INTERIOR', phrase: humanize },
  },
  kit: { MISSING: { category: 'KIT', phrase: humanize } },
  electrical: {
    FAULT: { category: 'ELECTRICAL', phrase: humanize },
    ON: { category: 'ELECTRICAL', phrase: humanize },
    SEEN: { category: 'OBSERVATION', phrase: humanize },
  },
};

function fieldAction(formData: VoucherFormData, section: string, field: VoucherField): Draft | null {
  const valueKey = voucherFieldValueKey(section, field.key);
  const code = asText(formData[valueKey]).toUpperCase();
  const rule = SECTION_RULES[section]?.[code];
  if (!rule) return null;
  const phrase = rule.phrase(code);
  const detail = field.kind === 'selectDetail' ? asText(formData[`${valueKey}.detail`]) : '';
  const head = phrase === null ? field.label : `${field.label}${SEP}${phrase}`;
  return {
    category: rule.category,
    fieldRef: `field:${valueKey}`,
    label: clip(detail ? `${head}: ${detail}` : head),
    markIds: [],
  };
}

/** Select answers that need work, in template order (tyres and items excluded). */
function fieldActions(formData: VoucherFormData): Draft[] {
  return PREOPEN_TEMPLATE.sections
    .filter((s) => s.key in SECTION_RULES)
    .flatMap((s) =>
      s.fields
        .filter((f) => f.kind === 'select' || f.kind === 'selectDetail')
        .map((f) => fieldAction(formData, s.key, f))
        .filter((a): a is Draft => a !== null),
    );
}

// ---------------------------------------------------------------- tyres

function tyreLabel(wheel: Wheel, flag: TyreFlag, dot: string, tread: string, input: DeriveInput): string {
  const name = `${WHEEL_LABEL[wheel]} tyre`;
  switch (flag) {
    case 'AGE':
      return `${name}${SEP}older than ${input.settings.tyreMaxAgeYears} years (DOT ${dot})`;
    case 'LEGAL':
      return `${name}${SEP}tread ${tread} mm, below legal ${LEGAL_TREAD_MM} mm`;
    case 'REPLACE_SOON':
      return `${name}${SEP}tread ${tread} mm, replace soon (under ${input.settings.treadReplaceMm} mm)`;
    case 'SIDEWALL':
      return `${name}${SEP}sidewall damaged`;
  }
}

/** One action per tyre auto-flag, wheel by wheel. */
function tyreActions(input: DeriveInput): Draft[] {
  const value = (field: string) => input.formData[voucherFieldValueKey(TYRES_SECTION, field)];
  const settings = { now: input.now, maxAgeYears: input.settings.tyreMaxAgeYears, replaceMm: input.settings.treadReplaceMm };
  return ALL_WHEELS.flatMap((wheel) => {
    const reading = { dot: value(`dot${wheel}`), tread: value(`tread${wheel}`), sidewall: value(`sidewall${wheel}`) };
    return tyreFlags(reading, settings).map((flag): Draft => ({
      category: 'TYRES',
      fieldRef: `tyre:${wheel}:${flag}`,
      label: clip(tyreLabel(wheel, flag, asText(reading.dot), asText(reading.tread), input)),
      markIds: [],
    }));
  });
}

// ---------------------------------------------------------------- free-text items

function itemActions(formData: VoucherFormData): Draft[] {
  const section = PREOPEN_TEMPLATE.sections.find((s) => s.key === ITEMS_SECTION);
  return (section?.fields ?? []).flatMap((f): Draft[] => {
    const n = ITEM_KEY.exec(f.key)?.[1];
    const label = clip(asText(formData[voucherFieldValueKey(ITEMS_SECTION, f.key)]));
    return n && label ? [{ category: 'OTHER', fieldRef: `item:${n}`, label, markIds: [] }] : [];
  });
}

// ---------------------------------------------------------------- entry point

const rank = (c: ActionCategory): number => ACTION_CATEGORIES.indexOf(c);

/** Derive the Stage 2 prep actions from a submitted Stage 1 check. */
export function deriveActions(input: DeriveInput): DerivedAction[] {
  const drafts = [...markActions(input), ...fieldActions(input.formData), ...tyreActions(input), ...itemActions(input.formData)];
  return drafts
    .map((d, i) => ({ d, i }))
    .sort((a, b) => rank(a.d.category) - rank(b.d.category) || a.i - b.i)
    .map(({ d }, sort) => ({ ...d, sort }));
}
