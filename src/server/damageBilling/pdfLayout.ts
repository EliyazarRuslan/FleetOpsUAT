// Pure print model of a signed Settlement Statement (spec 2026-10-26 §8).
// Charges are grouped by repair type with the affected panels and mark refs;
// bodywork prints ONE package amount per line and never a per-panel price or
// unit rate (decision 2026-10-23) — so no line on the statement carries a
// rate × quantity breakdown at all. Photo evidence: NEW-mark photos first,
// then the walk-around set, capped at MAX_PDF_PHOTOS with slots reserved for
// each (selectPdfPhotos) so the walk-around always shows.
import { CHARGE_GROUPS } from '@/lib/damageBilling/settlement';
import { panelLabel } from '@/lib/damageBilling/panels';
import type { LineKind } from '@/lib/damageBilling/types';
import { walkaroundAngleLabel } from '@/lib/damageBilling/walkaround';
import type { DiagramType } from '@/lib/vehicleCondition/types';
import { formatStamp } from '@/server/pdf/houseStyle';
import { TENANT } from '@/lib/tenant';
import type { AssessmentInputs, EvidencePhoto } from './inputs';

export const MAX_PDF_PHOTOS = 24;
/** Slots each kind keeps when both overflow; slots one kind leaves unused go to the other. */
export const MAX_PDF_MARK_PHOTOS = 16;
export const MAX_PDF_WALKAROUND_PHOTOS = MAX_PDF_PHOTOS - MAX_PDF_MARK_PHOTOS;

/** Up to 24 photos: mark photos first (up to 16 when the walk-around fills its 8), then the walk-around. */
export function selectPdfPhotos<T extends Pick<EvidencePhoto, 'kind'>>(photos: readonly T[]): T[] {
  const marks = photos.filter((p) => p.kind !== 'WALKAROUND');
  const walks = photos.filter((p) => p.kind === 'WALKAROUND');
  const walkTake = Math.min(walks.length, Math.max(MAX_PDF_WALKAROUND_PHOTOS, MAX_PDF_PHOTOS - marks.length));
  const markTake = Math.min(marks.length, MAX_PDF_PHOTOS - walkTake);
  return [...marks.slice(0, markTake), ...walks.slice(0, walkTake)];
}

export interface SettlementLine {
  kind: LineKind;
  label: string;
  markIds: readonly string[];
  panelIds: readonly string[];
  amount: number | null;
}

export interface SettlementPdfInput {
  ref: string;
  vehicleNumber: string;
  model: string | null;
  agreementNo: string | null;
  customerName: string | null;
  customerCode: string | null;
  checkOutAt: string | null;
  checkInAt: string | null;
  diagramType: DiagramType;
  readings: AssessmentInputs['readings'];
  marks: readonly { id: string; zoneLabel: string; damageType: string }[];
  lines: readonly SettlementLine[];
  subtotal: number;
  gstRate: number;
  gstAmount: number;
  total: number;
  photos: readonly EvidencePhoto[];
  signerName: string;
  signedAt: string;
}

export interface LayoutItem { label: string; notes: string[]; amount: string }
export interface SettlementLayout {
  title: string;
  ref: string;
  subline: string;
  identity: string[];
  details: Array<readonly [string, string]>;
  readings: Array<readonly [string, string, string, string]>;
  groups: Array<{ title: string; items: LayoutItem[] }>;
  totals: Array<readonly [string, string]>;
  photos: Array<{ url: string; caption: string }>;
  signature: { name: string; signedAt: string };
  acceptance: string[];
}

export const money = (n: number): string =>
  `S$${n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const km = (n: number | null | undefined): string => (n == null ? '-' : `${n.toLocaleString('en-SG')} km`);
const eighths = (n: number | null | undefined): string => (n == null ? '-' : `${n}/8`);
const pct = (n: number | null | undefined): string => (n == null ? '-' : `${n}%`);
const signed = (n: number, unit: string): string => `${n > 0 ? '+' : ''}${n.toLocaleString('en-SG')}${unit}`;
const diff = (out: number | null | undefined, inn: number | null | undefined, unit: string): string =>
  (out == null || inn == null ? '-' : signed(inn - out, unit));

function readingRows(r: AssessmentInputs['readings']): SettlementLayout['readings'] {
  const out = r.out;
  const rows: Array<readonly [string, string, string, string]> = [
    ['Odometer', km(out?.odometerKm), km(r.in.odometerKm), diff(out?.odometerKm, r.in.odometerKm, ' km')],
  ];
  const ev = r.in.energy === 'EV' || out?.energy === 'EV';
  if (ev) rows.push(['Battery', pct(out?.batteryPct), pct(r.in.batteryPct), diff(out?.batteryPct, r.in.batteryPct, '%')]);
  else rows.push(['Fuel', eighths(out?.fuelEighths), eighths(r.in.fuelEighths), diff(out?.fuelEighths, r.in.fuelEighths, '/8')]);
  return rows;
}

const DAMAGE_WORD: Record<string, string> = {
  SCRATCH: 'scratch', DENT: 'dent', CRACK: 'crack', CHIP: 'chip', STAIN: 'stain', TEAR: 'tear', MISSING: 'missing', OTHER: 'damage',
};

function numberList(word: string, ns: number[]): string | null {
  if (ns.length === 0) return null;
  return `${word}${ns.length === 1 ? '' : 's'} ${[...ns].sort((a, b) => a - b).join(', ')}`;
}

interface Refs { markNo: ReadonlyMap<string, number>; photoNos: ReadonlyMap<string, number[]> }

function lineNotes(line: SettlementLine, input: SettlementPdfInput, refs: Refs): string[] {
  const panels = line.panelIds.map((id) => panelLabel(input.diagramType, id) ?? id);
  const areas = panels.length === 0
    ? [...new Set(line.markIds.map((id) => input.marks.find((m) => m.id === id)?.zoneLabel).filter((z): z is string => Boolean(z)))]
    : [];
  const marks = numberList('Mark', line.markIds.map((id) => refs.markNo.get(id)).filter((n): n is number => n !== undefined));
  const photos = numberList('Photo', [...new Set(line.markIds.flatMap((id) => refs.photoNos.get(id) ?? []))]);
  return [
    ...(panels.length ? [`Panels: ${panels.join(', ')}`] : []),
    ...(areas.length ? [`Areas: ${areas.join(', ')}`] : []),
    ...([marks, photos].some(Boolean) ? [[marks, photos].filter(Boolean).join(' · ')] : []),
  ];
}

function photoList(input: SettlementPdfInput, markNo: ReadonlyMap<string, number>): SettlementLayout['photos'] {
  return selectPdfPhotos(input.photos).map((p, i) => {
    const mark = p.markId ? input.marks.find((m) => m.id === p.markId) : undefined;
    const what = mark
      ? `Mark ${markNo.get(mark.id)} · ${mark.zoneLabel || 'Unplaced'} · ${DAMAGE_WORD[mark.damageType] ?? 'damage'}`
      : p.kind === 'WALKAROUND' ? `Walk-around · ${p.angle ? walkaroundAngleLabel(p.angle) : 'photo'}` : 'Photo';
    return { url: p.url, caption: `Photo ${i + 1} · ${what}` };
  });
}

function photoNumbers(photos: readonly EvidencePhoto[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  selectPdfPhotos(photos).forEach((p, i) => {
    if (p.markId) out.set(p.markId, [...(out.get(p.markId) ?? []), i + 1]);
  });
  return out;
}

const gstLabel = (rate: number): string => `GST ${Number((rate * 100).toFixed(2))}%`;

export function buildSettlementLayout(input: SettlementPdfInput): SettlementLayout {
  const markNo = new Map(input.marks.map((m, i) => [m.id, i + 1]));
  const refs: Refs = { markNo, photoNos: photoNumbers(input.photos) };
  const groups = CHARGE_GROUPS.map((g) => ({
    title: g.title,
    items: input.lines
      .filter((l) => (g.kinds as readonly LineKind[]).includes(l.kind))
      .map((l) => ({ label: l.label, notes: lineNotes(l, input, refs), amount: l.amount === null ? 'Price needed' : money(l.amount) })),
  })).filter((g) => g.items.length > 0);
  const vehicle = [input.vehicleNumber, input.model].filter(Boolean).join(' · ');
  return {
    title: 'DAMAGE SETTLEMENT STATEMENT',
    ref: input.ref,
    subline: `Issued ${formatStamp(input.signedAt)} SGT`,
    identity: [vehicle, input.customerName ?? 'Customer', input.agreementNo ? `Agreement ${input.agreementNo}` : ''].filter(Boolean),
    details: [
      ['Vehicle', vehicle],
      ['Rental agreement', input.agreementNo ?? '-'],
      ['Customer', [input.customerName, input.customerCode ? `(${input.customerCode})` : null].filter(Boolean).join(' ') || '-'],
      ['Checked out', input.checkOutAt ? `${formatStamp(input.checkOutAt)} SGT` : '-'],
      ['Checked in', input.checkInAt ? `${formatStamp(input.checkInAt)} SGT` : '-'],
    ],
    readings: readingRows(input.readings),
    groups,
    totals: [
      ['Subtotal', money(input.subtotal)],
      [gstLabel(input.gstRate), money(input.gstAmount)],
      ['Total payable', money(input.total)],
    ],
    photos: photoList(input, markNo),
    signature: { name: input.signerName, signedAt: `${formatStamp(input.signedAt)} SGT` },
    acceptance: [
      'Bodywork is charged as one package per repair type at our list prices; amounts are before GST unless stated.',
      'The photos were taken at check-out and check-in and are referenced by mark number against each charge.',
      `Questions or disagreement with any item: reply to this email or call ${TENANT.tradingName} on ${TENANT.phone} quoting ${input.ref}.`,
    ],
  };
}
