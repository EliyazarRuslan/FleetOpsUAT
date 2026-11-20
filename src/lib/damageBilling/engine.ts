// Pure close-rental pricing engine (spec 2026-10-26 §6). No I/O.
// Money is computed in integer cents and emitted as dollars (2 dp).
// Decisions (flag in review):
// - Panel beating (ASIAN, +$/panel) stays a separate line even when bodywork
//   collapses to WHOLE_CAR: the price list states it per panel "if required"
//   and the whole-car price is a respray/repair package, not panel beating.
// - Only dented panels can carry panel beating; toggles on other panels are ignored.
// - Whole car when panels > 6, or when whole-car price is strictly lower than
//   the package (a tie keeps the itemised package).
// - WORKSHOP_QUOTE lines (rims, Continental panel beating) have amount null,
//   so they count as "price needed" until the CCE enters the quote.
import type { DamageType, DiagramType, DiagramView, EnergyKind, MarkStatus, Severity } from '@/lib/vehicleCondition/types';
import { MISSING_ITEM_RATE_CODES, RATE_CODES, type LineKind, type PriceTable, type RateRow } from './engineTypes';
import { evShortfallPct } from './evShortfall';
import { isBodyPanel, panelForLabel, panelLabel, type PanelLookup } from './panels';

export const DEFAULT_GST_RATE = 0.09;
/** More panels than this always prices as the whole car. */
export const WHOLE_CAR_PANEL_THRESHOLD = 6;

export interface EngineMark {
  id: string;
  view: DiagramView;
  zoneLabel: string;
  damageType: DamageType;
  severity: Severity;
  /** Optional: only NEW (or absent) marks are priced. */
  status?: MarkStatus;
  /** CCE-assigned physical panel id (coarse zones, or a correction). Ignored if not a body panel. */
  panelOverride?: string | null;
}

export interface EngineCompare {
  fuelShortfallEighths: number | null;
  /**
   * A check-out baseline condition exists. Without one the phone shows no comparison,
   * so no EV charge is billed (controller ruling 2026-11-17: never bill what the customer was not shown).
   */
  hasBaseline: boolean;
  /** Battery % at check-out (EV readings only); null when unknown. */
  evGivenPct: number | null;
  /** Battery % at check-in (EV readings only); null when unknown. */
  evReturnedPct: number | null;
  kmDriven: number | null;
  energy: EnergyKind | null;
}

export interface EngineChecklist {
  cleanliness: 'CLEAN' | 'ACCEPTABLE' | 'DIRTY' | null;
  /** Voucher item keys (remoteKeySet, spareTyre, …) or rate codes. */
  missingItems: readonly string[];
  warningLights: boolean;
}

export interface EngineInput {
  marks: readonly EngineMark[];
  diagramType: DiagramType;
  compare: EngineCompare;
  checklist: EngineChecklist;
  rates: readonly RateRow[];
  priceTable: PriceTable;
  mileageAllowanceKm: number | null;
  panelBeatingPanelIds: readonly string[];
  stickerPanels?: number;
  gstRate?: number;
}

export interface EngineLine {
  kind: LineKind;
  label: string;
  markIds: string[];
  panelIds: string[];
  quantity: number;
  unitRate: number | null;
  amount: number | null;
  /** Stable rate code behind a missing key / accessory line (its label follows the editable rate label). */
  code?: string;
}

export interface EngineResult {
  lines: EngineLine[];
  subtotal: number;
  gst: number;
  total: number;
  priceNeeded: boolean;
  coarseMarkIds: string[];
}

interface Priced { line: EngineLine; cents: number | null }
type RateLookup = (code: string) => { cents: number | null; row: RateRow | null };

type DamageClass = 'SCRATCH' | 'DENT' | 'MANUAL';
const DAMAGE_CLASS: Record<DamageType, DamageClass> = {
  SCRATCH: 'SCRATCH', CHIP: 'SCRATCH', DENT: 'DENT', CRACK: 'DENT',
  STAIN: 'MANUAL', TEAR: 'MANUAL', MISSING: 'MANUAL', OTHER: 'MANUAL',
};

const toDollars = (cents: number) => cents / 100;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function rateLookup(rates: readonly RateRow[]): RateLookup {
  const byCode = new Map(rates.filter((r) => r.active !== false).map((r) => [r.code, r]));
  return (code) => {
    const row = byCode.get(code) ?? null;
    const valid = row !== null && row.rate !== null && Number.isFinite(row.rate) && row.rate >= 0;
    return { row, cents: valid ? Math.round(row.rate! * 100) : null };
  };
}

function priced(
  kind: LineKind, label: string, quantity: number, rateCents: number | null,
  markIds: string[] = [], panelIds: string[] = [],
): Priced {
  const cents = rateCents === null ? null : Math.round(quantity * rateCents);
  return {
    line: {
      kind, label, markIds, panelIds, quantity,
      unitRate: rateCents === null ? null : toDollars(rateCents),
      amount: cents === null ? null : toDollars(cents),
    },
    cents,
  };
}

// ---------------------------------------------------------------- marks → buckets

interface PanelHit { worst: 'SCRATCH' | 'DENT'; markIds: string[] }
interface ManualHit { label: string; types: DamageType[]; markIds: string[]; panelIds: string[] }
interface Buckets {
  panels: Map<string, PanelHit>;
  bodyMarkIds: string[];
  manual: Map<string, ManualHit>;
  wheels: Map<string, { label: string; markIds: string[] }>;
  coarse: string[];
}

function resolveMark(type: DiagramType, m: EngineMark): PanelLookup {
  const o = m.panelOverride;
  if (o && isBodyPanel(type, o)) return { kind: 'BODY_PANEL', zoneId: o, panelId: o, panelLabel: panelLabel(type, o) ?? o };
  return panelForLabel(type, m.zoneLabel, m.view);
}

function addManual(b: Buckets, key: string, label: string, m: EngineMark, panelId?: string): void {
  const prev = b.manual.get(key) ?? { label, types: [], markIds: [], panelIds: panelId ? [panelId] : [] };
  b.manual.set(key, {
    ...prev,
    types: prev.types.includes(m.damageType) ? prev.types : [...prev.types, m.damageType],
    markIds: [...prev.markIds, m.id],
  });
}

function addBodyMark(b: Buckets, panelId: string, cls: 'SCRATCH' | 'DENT', id: string): void {
  const prev = b.panels.get(panelId);
  const worst = prev?.worst === 'DENT' || cls === 'DENT' ? 'DENT' : 'SCRATCH';
  b.panels.set(panelId, { worst, markIds: [...(prev?.markIds ?? []), id] });
  b.bodyMarkIds.push(id);
}

function bucketMarks(type: DiagramType, marks: readonly EngineMark[]): Buckets {
  const b: Buckets = { panels: new Map(), bodyMarkIds: [], manual: new Map(), wheels: new Map(), coarse: [] };
  for (const m of marks) {
    if (m.status !== undefined && m.status !== 'NEW') continue;
    const hit = resolveMark(type, m);
    const cls = DAMAGE_CLASS[m.damageType] ?? 'MANUAL';
    if (hit.kind === 'COARSE') b.coarse.push(m.id);
    else if (hit.kind === 'BODY_PANEL' && cls !== 'MANUAL') addBodyMark(b, hit.panelId!, cls, m.id);
    else if (hit.kind === 'BODY_PANEL') addManual(b, `P:${hit.panelId}`, hit.panelLabel ?? m.zoneLabel, m, hit.panelId);
    else if (hit.group === 'WHEEL') {
      const prev = b.wheels.get(hit.zoneId!) ?? { label: m.zoneLabel, markIds: [] };
      b.wheels.set(hit.zoneId!, { ...prev, markIds: [...prev.markIds, m.id] });
    } else addManual(b, `${hit.group === 'INTERIOR' ? 'I' : 'X'}:${hit.zoneId}`, m.zoneLabel, m);
  }
  return b;
}

// ---------------------------------------------------------------- bodywork

function bodyworkLines(b: Buckets, table: PriceTable, rate: RateLookup): Priced[] {
  const entries = [...b.panels];
  const scratch = entries.filter(([, p]) => p.worst === 'SCRATCH');
  const dent = entries.filter(([, p]) => p.worst === 'DENT');
  const n = entries.length;
  if (n === 0) return [];
  const s = rate(RATE_CODES.bodyScratch(table)).cents;
  const d = rate(RATE_CODES.bodyDent(table)).cents;
  const whole = rate(dent.length ? RATE_CODES.wholeCarDent(table) : RATE_CODES.wholeCarScratch(table)).cents;
  const pkg = (scratch.length && s === null) || (dent.length && d === null)
    ? null
    : scratch.length * (s ?? 0) + dent.length * (d ?? 0);
  if (n > WHOLE_CAR_PANEL_THRESHOLD || (whole !== null && pkg !== null && whole < pkg)) {
    const label = `Whole car (${dent.length ? 'dent' : 'scratch'}, ${plural(n, 'panel')})`;
    return [priced('WHOLE_CAR', label, 1, whole, [...b.bodyMarkIds], entries.map(([id]) => id))];
  }
  const group = (kind: 'SCRATCH' | 'DENT', list: typeof entries, cents: number | null, word: string): Priced[] =>
    list.length === 0
      ? []
      : [priced(kind, `${word} repair (${plural(list.length, 'panel')})`, list.length, cents,
        list.flatMap(([, p]) => p.markIds), list.map(([id]) => id))];
  return [...group('SCRATCH', scratch, s, 'Scratch'), ...group('DENT', dent, d, 'Dent')];
}

function panelBeatingLines(b: Buckets, input: EngineInput, rate: RateLookup): Priced[] {
  const toggled = new Set(input.panelBeatingPanelIds);
  const list = [...b.panels].filter(([id, p]) => p.worst === 'DENT' && toggled.has(id));
  if (list.length === 0) return [];
  const markIds = list.flatMap(([, p]) => p.markIds);
  const panelIds = list.map(([id]) => id);
  const label = `Panel beating (${plural(list.length, 'panel')})`;
  if (input.priceTable === 'CONTINENTAL') {
    return [priced('WORKSHOP_QUOTE', `${label}: workshop quote`, 1, null, markIds, panelIds)];
  }
  return [priced('PANEL_BEATING', label, list.length, rate(RATE_CODES.panelBeatingAsian).cents, markIds, panelIds)];
}

function damageOtherLines(b: Buckets): Priced[] {
  const quotes = [...b.wheels.values()].map((w) => priced('WORKSHOP_QUOTE', `${w.label}: workshop quote`, 1, null, w.markIds));
  const manual = [...b.manual.values()].map((m) =>
    priced('MANUAL', `${m.label}: ${m.types.map((t) => t.toLowerCase()).join(', ')}`, 1, null, m.markIds, m.panelIds));
  return [...quotes, ...manual];
}

// ---------------------------------------------------------------- other charges

function stickerLines(input: EngineInput): Priced[] {
  const n = input.stickerPanels ?? 0;
  if (!Number.isFinite(n) || n <= 0) return [];
  const band = input.rates.find((r) =>
    r.active !== false && r.category === 'STICKER' && (r.priceTable === 'ANY' || r.priceTable === input.priceTable)
    && r.bandMin !== undefined && r.bandMax !== undefined && n >= r.bandMin && n <= r.bandMax);
  const cents = band ? rateLookup([band])(band.code).cents : null;
  return [priced('STICKER', `Logo sticker removal (${plural(n, 'panel')})`, 1, cents)];
}

function energyLines(c: EngineCompare, rate: RateLookup): Priced[] {
  const out: Priced[] = [];
  const fuel = c.fuelShortfallEighths;
  if (c.energy !== 'EV' && fuel !== null && Number.isFinite(fuel) && fuel > 0) {
    out.push(priced('FUEL', `Fuel top-up (${fuel}/8 tank)`, fuel, rate(RATE_CODES.fuelEighth).cents));
    out.push(priced('FUEL_SURCHARGE', 'Refuelling surcharge', 1, rate(RATE_CODES.fuelSurcharge).cents));
  }
  const ev = c.energy === 'EV' && c.hasBaseline ? evShortfallPct(c.evGivenPct, c.evReturnedPct) : 0;
  if (ev > 0) {
    out.push(priced('EV_CHARGE', `EV recharge (${ev}% battery)`, ev, rate(RATE_CODES.evPct).cents));
    // Same flat surcharge rate as refuelling; the kind stays FUEL_SURCHARGE (one energy kind per vehicle).
    out.push(priced('FUEL_SURCHARGE', 'Recharging surcharge', 1, rate(RATE_CODES.fuelSurcharge).cents));
  }
  return out;
}

function mileageLines(input: EngineInput, rate: RateLookup): Priced[] {
  const { mileageAllowanceKm: allowance } = input;
  const km = input.compare.kmDriven;
  if (allowance === null || km === null || !Number.isFinite(km)) return [];
  const excess = km - allowance;
  if (excess <= 0) return [];
  return [priced('MILEAGE', `Excess mileage (${excess} km over ${allowance} km)`, excess, rate(RATE_CODES.mileageKm).cents)];
}

function itemKind(code: string): LineKind {
  if (code.startsWith('KEY_')) return 'KEYS';
  if (code.startsWith('ACC_')) return 'ACCESSORY';
  return 'MANUAL';
}

const ITEM_RATE_CODES: ReadonlySet<string> = new Set(Object.values(MISSING_ITEM_RATE_CODES));

function checklistLines(c: EngineChecklist, rate: RateLookup): Priced[] {
  const out: Priced[] = [];
  if (c.cleanliness === 'DIRTY') out.push(priced('CLEANING', 'Cleaning', 1, rate(RATE_CODES.cleaning).cents));
  const seen = new Set<string>();
  for (const item of c.missingItems) {
    const known = MISSING_ITEM_RATE_CODES[item] ?? (ITEM_RATE_CODES.has(item) ? item : null);
    const key = known ?? `?${item}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (known === null) {
      out.push(priced('MANUAL', `Missing item: ${item}`, 1, null));
      continue;
    }
    const { row, cents } = rate(known);
    const p = priced(itemKind(known), `Missing: ${row?.label ?? item}`, 1, cents);
    out.push({ ...p, line: { ...p.line, code: known } });
  }
  if (c.warningLights) out.push(priced('WARNING_LIGHTS', 'Warning lights on', 1, rate(RATE_CODES.warningLights).cents));
  return out;
}

// ---------------------------------------------------------------- entry point

function validate(input: EngineInput): number {
  const gst = input.gstRate ?? DEFAULT_GST_RATE;
  if (!Number.isFinite(gst) || gst < 0 || gst > 1) throw new RangeError(`gstRate must be within 0–1, got ${gst}`);
  const a = input.mileageAllowanceKm;
  if (a !== null && (!Number.isFinite(a) || a < 0)) throw new RangeError(`mileageAllowanceKm must be ≥ 0, got ${a}`);
  return gst;
}

/** Price a check-in assessment. Lines are ordered for display; totals cover priced lines only. */
export function priceAssessment(input: EngineInput): EngineResult {
  const gstRate = validate(input);
  const rate = rateLookup(input.rates);
  const b = bucketMarks(input.diagramType, input.marks);
  const all: Priced[] = [
    ...bodyworkLines(b, input.priceTable, rate),
    ...panelBeatingLines(b, input, rate),
    ...damageOtherLines(b),
    ...stickerLines(input),
    ...energyLines(input.compare, rate),
    ...mileageLines(input, rate),
    ...checklistLines(input.checklist, rate),
  ];
  const subtotalCents = all.reduce((sum, p) => sum + (p.cents ?? 0), 0);
  const gstCents = Math.round(subtotalCents * gstRate);
  return {
    lines: all.map((p) => p.line),
    subtotal: toDollars(subtotalCents),
    gst: toDollars(gstCents),
    total: toDollars(subtotalCents + gstCents),
    priceNeeded: all.some((p) => p.cents === null),
    coarseMarkIds: b.coarse,
  };
}
