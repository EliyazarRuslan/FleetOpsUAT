/**
 * Executive look — what the masthead eyebrow and the summary strip say for
 * each form: rental (one-leg and the old two-section voucher), Vehicle
 * Exchange and Service Breakdown. Pure layout data; pdfExecutive.ts draws it.
 *
 * `consumed` lists the form keys the strip prints in full. The stage body
 * leaves those out, so nothing is printed twice and nothing is dropped: a
 * section whose every field is in the strip is not printed as a block.
 */
import type { PDFFont } from 'pdf-lib';
import { OPEN_VOUCHER_FIELD_KEY, rentalLegOf, rentalTermOf } from '@/lib/vehicleVouchers/rentalLegs';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { CONTENT_W, type Fonts } from '@/server/pdf/houseStyle';
import { wrapText } from './conditionBlock';

export type SummaryTone = 'ink' | 'muted' | 'faint';

export interface SummaryLine { text: string; size: number; bold: boolean; tone: SummaryTone; height: number }
export interface SummaryCell { label: string; lines: SummaryLine[] }
/** One row of the strip: `widths[i]` is the full width of `cells[i]`. */
export interface SummaryRow { widths: number[]; cells: SummaryCell[] }

export interface ExecSummary {
  eyebrow: string;
  rows: SummaryRow[];
  /** One muted line under the strip (a Close voucher's link to its Open), or null. */
  note: string | null;
  consumed: ReadonlySet<string>;
}

export const SUMMARY_PAD_X = 12;
const VALUE_SIZE = 9.4;
const VALUE_LINE_H = 11.5;
const SMALL_SIZE = 7.5;
const SMALL_LINE_H = 10;
const PLATE_SIZE = 14;
const PLATE_LINE_H = 15;

export const FOLLOWS_OPEN_TEXT = 'Follows open voucher';
export const NO_OPEN_TEXT = 'No open voucher on record';

/** `2026-12-09` → `09 Dec 2026`; anything else unchanged. */
export function formatVoucherDate(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return raw.trim();
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return raw.trim();
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const answer = (form: VehicleVoucherForm, key: string): string => {
  const value = form.formData[key];
  return value === undefined || value === null ? '' : String(value).trim();
};

/* ── Cell builders ─────────────────────────────────────────────────────── */

interface Build { form: VehicleVoucherForm; fonts: Fonts; widths: number[] }

const innerOf = (b: Build, i: number): number => b.widths[i] - SUMMARY_PAD_X * 2;

function widthsOf(ratios: readonly number[]): number[] {
  const total = ratios.reduce((sum, r) => sum + r, 0);
  return ratios.map((r) => (CONTENT_W * r) / total);
}

/** `text` wrapped to `width` in full — never cut; the strip grows to its tallest cell. */
function valueLines(text: string, font: PDFFont, size: number, width: number, bold: boolean, lineH = VALUE_LINE_H): SummaryLine[] {
  return wrapText(text || '-', font, size, width).map((line) => ({
    text: line, size, bold, tone: text ? 'ink' : 'faint', height: lineH,
  }));
}

function smallLines(text: string, fonts: Fonts, width: number): SummaryLine[] {
  if (text === '') return [];
  return wrapText(text, fonts.regular, SMALL_SIZE, width).map((line) => ({
    text: line, size: SMALL_SIZE, bold: false, tone: 'muted', height: SMALL_LINE_H,
  }));
}

const plateCell = (b: Build, i: number, plate: string): SummaryCell => ({
  label: 'Vehicle', lines: valueLines(plate, b.fonts.bold, PLATE_SIZE, innerOf(b, i), true, PLATE_LINE_H),
});

const boldCell = (b: Build, i: number, label: string, value: string, size = VALUE_SIZE): SummaryCell => ({
  label, lines: valueLines(value, b.fonts.bold, size, innerOf(b, i), true),
});

/** A name in bold with smaller lines under it; the job's company is added when it says something new. */
function partyCell(b: Build, i: number, label: string, name: string, extra: readonly string[]): SummaryCell {
  const company = b.form.company?.trim() ?? '';
  const under = [...extra, company && company.toLowerCase() !== name.toLowerCase() ? company : ''];
  return {
    label,
    lines: [
      ...valueLines(name, b.fonts.bold, VALUE_SIZE, innerOf(b, i), true),
      ...under.flatMap((text) => smallLines(text, b.fonts, innerOf(b, i))),
    ],
  };
}

function whenCell(label: string, date: string, time: string): SummaryCell {
  return {
    label,
    lines: [
      { text: date ? formatVoucherDate(date) : '-', size: VALUE_SIZE, bold: true, tone: date ? 'ink' : 'faint', height: VALUE_LINE_H },
      ...(time ? [{ text: time, size: 8.25, bold: false, tone: 'muted' as const, height: SMALL_LINE_H }] : []),
    ],
  };
}

/* ── Rental ────────────────────────────────────────────────────────────── */

// Keep the plate and date on one line and give names and models room to wrap.
const CUSTOMER_RATIOS = [105, 113, 110, 99, 88] as const;
const RENTAL_DETAILS = ['hirer', 'makeModel', 'vehicleRegNo', 'agreementNo', OPEN_VOUCHER_FIELD_KEY] as const;

/** `SHORT-TERM RENTAL · OPEN`; the old two-section voucher covers both legs, so it names the term only. */
function rentalEyebrow(template: VoucherTemplate): string {
  const term = rentalTermOf(template.id) === 'lt' ? 'LONG-TERM' : 'SHORT-TERM';
  const leg = rentalLegOf(template.id);
  return leg ? `${term} RENTAL · ${leg.toUpperCase()}` : `${term} RENTAL`;
}

/** The Close voucher's link to its Open (ruling R1: `details.openVoucherNo`); null on any other voucher. */
export function openLinkLine(template: VoucherTemplate, form: VehicleVoucherForm): string | null {
  if (rentalLegOf(template.id) !== 'close') return null;
  const stored = answer(form, `details.${OPEN_VOUCHER_FIELD_KEY}`);
  if (stored.startsWith('VF-')) return `${FOLLOWS_OPEN_TEXT} ${stored}`;
  return stored === '' ? NO_OPEN_TEXT : stored;
}

function rentalSummary(template: VoucherTemplate, form: VehicleVoucherForm, fonts: Fonts): ExecSummary {
  const b: Build = { form, fonts, widths: widthsOf(CUSTOMER_RATIOS) };
  const leg = rentalLegOf(template.id) ?? 'open';
  const plate = answer(form, 'details.vehicleRegNo') || form.vehicleNumber || '';
  return {
    eyebrow: rentalEyebrow(template),
    rows: [{
      widths: b.widths,
      cells: [
        plateCell(b, 0, plate),
        boldCell(b, 1, 'Make / model', answer(form, 'details.makeModel'), VALUE_SIZE - 0.4),
        partyCell(b, 2, 'Hirer', answer(form, 'details.hirer'), []),
        boldCell(b, 3, 'Agreement no.', answer(form, 'details.agreementNo')),
        whenCell(leg === 'close' ? 'Returned' : 'Handed over', answer(form, `${leg}.date`), answer(form, `${leg}.time`)),
      ],
    }],
    note: openLinkLine(template, form),
    consumed: new Set(RENTAL_DETAILS.map((key) => `details.${key}`)),
  };
}

/* ── Vehicle Exchange ──────────────────────────────────────────────────── */

/** Row 2's first two cells line up under row 1's; the address takes the rest. */
const EXCHANGE_TOP = [1, 1.6, 1.1, 1.1] as const;
const EXCHANGE_BOTTOM = [1, 1.6, 2.2] as const;
const EXCHANGE_DETAILS = ['companyName', 'userName', 'agreementNo', 'jobCard', 'driverContact', 'address'] as const;

function exchangeSummary(form: VehicleVoucherForm, fonts: Fonts): ExecSummary {
  const top: Build = { form, fonts, widths: widthsOf(EXCHANGE_TOP) };
  const bottom: Build = { form, fonts, widths: widthsOf(EXCHANGE_BOTTOM) };
  const plate = form.vehicleNumber?.trim() || answer(form, 'cust-in.regNo');
  return {
    eyebrow: 'VEHICLE EXCHANGE',
    rows: [
      {
        widths: top.widths,
        cells: [
          plateCell(top, 0, plate),
          partyCell(top, 1, 'Company', answer(form, 'details.companyName'), []),
          boldCell(top, 2, 'Agreement no.', answer(form, 'details.agreementNo')),
          boldCell(top, 3, 'Job card', answer(form, 'details.jobCard')),
        ],
      },
      {
        widths: bottom.widths,
        cells: [
          boldCell(bottom, 0, 'User’s name', answer(form, 'details.userName')),
          boldCell(bottom, 1, 'Driver / contact', answer(form, 'details.driverContact')),
          boldCell(bottom, 2, 'Address', answer(form, 'details.address')),
        ],
      },
    ],
    note: null,
    consumed: new Set(EXCHANGE_DETAILS.map((key) => `details.${key}`)),
  };
}

/* ── Service Breakdown ─────────────────────────────────────────────────── */

const BREAKDOWN_CONSUMED = [
  'vehicle.vehicleNo', 'vehicle.model', 'vehicle.mileage', 'vehicle.customerName', 'vehicle.contact', 'vehicle.agreementNo',
  'breakdown.activationDate', 'breakdown.activationTime',
] as const;

/** `48210` → `48,210 km`; anything that is not a plain number is printed as typed. */
function mileageText(raw: string): string {
  if (raw === '') return '';
  return /^\d+(\.\d+)?$/.test(raw) ? `${Number(raw).toLocaleString('en-SG')} km` : raw;
}

function breakdownSummary(form: VehicleVoucherForm, fonts: Fonts): ExecSummary {
  const b: Build = { form, fonts, widths: widthsOf(CUSTOMER_RATIOS) };
  const plate = answer(form, 'vehicle.vehicleNo') || form.vehicleNumber || '';
  const model: SummaryCell = {
    label: 'Model',
    lines: [
      ...valueLines(answer(form, 'vehicle.model'), fonts.bold, VALUE_SIZE - 0.4, innerOf(b, 1), true),
      ...smallLines(mileageText(answer(form, 'vehicle.mileage')), fonts, innerOf(b, 1)),
    ],
  };
  return {
    eyebrow: 'SERVICE BREAKDOWN',
    rows: [{
      widths: b.widths,
      cells: [
        plateCell(b, 0, plate),
        model,
        partyCell(b, 2, 'Customer', answer(form, 'vehicle.customerName'), [answer(form, 'vehicle.contact')]),
        boldCell(b, 3, 'Agreement no.', answer(form, 'vehicle.agreementNo')),
        whenCell('Activated', answer(form, 'breakdown.activationDate'), answer(form, 'breakdown.activationTime')),
      ],
    }],
    note: null,
    consumed: new Set(BREAKDOWN_CONSUMED),
  };
}

/* ── Entry ─────────────────────────────────────────────────────────────── */

/** The eyebrow, strip and consumed keys for a form in the Executive look. */
export function executiveSummaryOf(template: VoucherTemplate, form: VehicleVoucherForm, fonts: Fonts): ExecSummary {
  if (template.category === 'EXCHANGE') return exchangeSummary(form, fonts);
  if (template.category === 'BREAKDOWN') return breakdownSummary(form, fonts);
  return rentalSummary(template, form, fonts);
}
