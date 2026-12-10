/**
 * Executive look for voucher PDFs (rental voucher split, 2026-12-10, mockup A):
 * the palette, the page frame (top bars, masthead, summary strip, continuation
 * header, footer) and the small drawing primitives the stage body
 * (pdfExecutiveStage.ts) shares. pdf.ts branches into these when
 * {@link isExecutiveLook} says so; every other voucher keeps the house style.
 *
 * Mockup px × 0.75 = pt. Helvetica (pdf-lib standard fonts) throughout; gold
 * is for bars and hairlines only, never text on white. Colours are literal
 * `rgb()` mirrors — pdf-lib has no CSS variables.
 */
import {
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  type PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import { RENTAL_LEG_TYPE_IDS, rentalLegOf, rentalTermOf, OPEN_VOUCHER_FIELD_KEY } from '@/lib/vehicleVouchers/rentalLegs';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { TENANT } from '@/lib/tenant';
import { CONTENT_W, MARGIN, PAGE_H, PAGE_W, formatStamp, safeLine, type Fonts } from '@/server/pdf/houseStyle';
import { wrapText } from './conditionBlock';
import { detailsStripText, fitToWidth } from './pdfDetailsStrip';

/* ── Palette ───────────────────────────────────────────────────────────── */

export const EXEC = {
  /** #1C1C1E */
  charcoal: rgb(0.11, 0.11, 0.118),
  /** #F5A623 — bars and hairlines only. */
  gold: rgb(0.961, 0.651, 0.137),
  /** #8A5A00 — gold-dark text on white. */
  goldText: rgb(0.541, 0.353, 0),
  /** #3A3A3C */
  ink2: rgb(0.227, 0.227, 0.235),
  /** #5F5F63 */
  muted: rgb(0.373, 0.373, 0.388),
  /** #6E6E73 */
  faint: rgb(0.431, 0.431, 0.451),
  /** #E4DDD5 */
  border: rgb(0.894, 0.867, 0.835),
  /** #ECE7E1 */
  rowRule: rgb(0.925, 0.906, 0.882),
  /** #FAF8F5 */
  panel: rgb(0.98, 0.973, 0.961),
  /** #15803D */
  success: rgb(0.082, 0.502, 0.239),
  white: rgb(1, 1, 1),
} as const;

/** True for the one-leg rental vouchers (Part 1); keyed on the id so derived templates follow. */
export function isExecutiveLook(template: VoucherTemplate): boolean {
  return RENTAL_LEG_TYPE_IDS.includes(template.id);
}

/* ── Shared context ────────────────────────────────────────────────────── */

/** The renderer's cursor state (structurally pdf.ts's Ctx). */
export interface ExecCtx {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  fonts: Fonts;
  template: VoucherTemplate;
  form: VehicleVoucherForm;
  logo: PDFImage | null;
}

/* ── Primitives ────────────────────────────────────────────────────────── */

export const RADIUS = 4.5;
export const HAIRLINE = 0.75;
/** Small caps label: 9px semibold, 0.14em tracking in the mockup. */
export const LABEL_SIZE = 6.75;
const LABEL_TRACKING = 0.95;

interface TextStyle {
  size: number;
  font: PDFFont;
  color: RGB;
  /** Extra space after every glyph (PDF `Tc`), in points. */
  tracking?: number;
}

export function trackedWidth(text: string, style: TextStyle): number {
  const safe = safeLine(text);
  return style.font.widthOfTextAtSize(safe, style.size) + (style.tracking ?? 0) * Math.max(0, safe.length - 1);
}

/** One line of text, letter-spaced when `tracking` is set. */
export function drawTracked(page: PDFPage, text: string, x: number, y: number, style: TextStyle): void {
  const safe = safeLine(text);
  if (!style.tracking) {
    page.drawText(safe, { x, y, size: style.size, font: style.font, color: style.color });
    return;
  }
  page.pushOperators(pushGraphicsState(), setCharacterSpacing(style.tracking));
  page.drawText(safe, { x, y, size: style.size, font: style.font, color: style.color });
  page.pushOperators(popGraphicsState());
}

/** Right-aligned at `right`. */
export function drawTrackedRight(page: PDFPage, text: string, right: number, y: number, style: TextStyle): void {
  drawTracked(page, text, right - trackedWidth(text, style), y, style);
}

/** A small upper-case label in the faint grey. */
export function drawLabel(page: PDFPage, fonts: Fonts, text: string, x: number, y: number): void {
  drawTracked(page, text.toUpperCase(), x, y, labelStyle(fonts));
}

export const labelStyle = (fonts: Fonts): TextStyle => ({
  size: LABEL_SIZE, font: fonts.bold, color: EXEC.faint, tracking: LABEL_TRACKING,
});

/** Label lines wrapped to `width` (the tracking is allowed for). */
export function labelLines(fonts: Fonts, text: string, width: number): string[] {
  return wrapText(text.toUpperCase(), fonts.bold, LABEL_SIZE + 0.6, width);
}

interface BoxStyle {
  fill?: RGB;
  border?: RGB;
  borderWidth?: number;
  radius?: number;
}

/** Rounded rectangle with its bottom-left at (x, y). */
export function drawRoundedBox(page: PDFPage, x: number, y: number, w: number, h: number, style: BoxStyle): void {
  const r = Math.min(style.radius ?? RADIUS, w / 2, h / 2);
  const path = `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} `
    + `H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
  page.drawSvgPath(path, {
    x, y: y + h,
    ...(style.fill ? { color: style.fill } : {}),
    ...(style.border ? { borderColor: style.border, borderWidth: style.borderWidth ?? HAIRLINE } : {}),
  });
}

export function drawRule(page: PDFPage, x1: number, x2: number, y: number, thickness: number, color: RGB): void {
  page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
}

/** Fit an image inside a box (never upscaled), centred; `alignLeft` pins it to the box's left edge. */
export function drawImageIn(page: PDFPage, image: PDFImage, x: number, y: number, w: number, h: number, alignLeft = false): void {
  const scale = Math.min(w / image.width, h / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, { x: alignLeft ? x : x + (w - width) / 2, y: y + (h - height) / 2, width, height });
}

/** `2026-12-09` → `09 Dec 2026`; anything else unchanged. */
export function formatVoucherDate(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return raw.trim();
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return raw.trim();
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/* ── Wording ───────────────────────────────────────────────────────────── */

export const FOLLOWS_OPEN_TEXT = 'Follows open voucher';
export const NO_OPEN_TEXT = 'No open voucher on record';

const answer = (form: VehicleVoucherForm, key: string): string => {
  const value = form.formData[key];
  return value === undefined || value === null ? '' : String(value).trim();
};

/** `SHORT-TERM RENTAL · OPEN`. */
export function eyebrowText(template: VoucherTemplate): string {
  const term = rentalTermOf(template.id) === 'lt' ? 'LONG-TERM' : 'SHORT-TERM';
  return `${term} RENTAL · ${(rentalLegOf(template.id) ?? 'open').toUpperCase()}`;
}

/** The Close voucher's link to its Open (ruling R1: `details.openVoucherNo`); null on an Open. */
export function openLinkLine(template: VoucherTemplate, form: VehicleVoucherForm): string | null {
  if (rentalLegOf(template.id) !== 'close') return null;
  const stored = answer(form, `details.${OPEN_VOUCHER_FIELD_KEY}`);
  if (stored.startsWith('VF-')) return `${FOLLOWS_OPEN_TEXT} ${stored}`;
  return stored === '' ? NO_OPEN_TEXT : stored;
}

/* ── Masthead (page 1) ─────────────────────────────────────────────────── */

const BAR_H = 4.5;
const HAIR_H = 1.5;
const TOP_H = BAR_H + HAIR_H;
const LOGO_W = 34;
const LOGO_H = 43;
const HEADER_PAD_TOP = 22;
const HEADER_PAD_BOTTOM = 18;

function drawTopBars(page: PDFPage): void {
  page.drawRectangle({ x: 0, y: PAGE_H - BAR_H, width: PAGE_W, height: BAR_H, color: EXEC.charcoal });
  page.drawRectangle({ x: 0, y: PAGE_H - TOP_H, width: PAGE_W, height: HAIR_H, color: EXEC.gold });
}

/** Logo, company block left; leg eyebrow, VF number, class + issued right. Returns the header's bottom. */
function drawMasthead(ctx: ExecCtx): number {
  const { page, fonts, form, template, logo } = ctx;
  const top = PAGE_H - TOP_H - HEADER_PAD_TOP;
  if (logo) drawImageIn(page, logo, MARGIN, top - LOGO_H, LOGO_W, LOGO_H);
  const textX = logo ? MARGIN + LOGO_W + 12 : MARGIN;

  drawTracked(page, 'GOLDBELL CAR RENTAL', textX, top - 15, { size: 11, font: fonts.bold, color: EXEC.charcoal, tracking: 2.4 });
  const contact = [TENANT.address, `${TENANT.phone} · ${TENANT.website}`];
  contact.forEach((line, index) => {
    drawTracked(page, line, textX, top - 28 - index * 11, { size: 8, font: fonts.regular, color: EXEC.muted });
  });

  const right = PAGE_W - MARGIN;
  drawTrackedRight(page, eyebrowText(template), right, top - 8, { size: 7.5, font: fonts.bold, color: EXEC.goldText, tracking: 1.35 });
  drawTrackedRight(page, form.voucherNo, right, top - 28, { size: 19.5, font: fonts.bold, color: EXEC.charcoal, tracking: 0.4 });
  const vehicleClass = template.vehicleClass === 'COMMERCIAL' ? 'Commercial vehicle' : 'Passenger vehicle';
  const stamp = formatStamp(form.createdAt);
  drawTrackedRight(page, stamp ? `${vehicleClass} · Issued ${stamp}` : vehicleClass, right, top - 40, {
    size: 8, font: fonts.regular, color: EXEC.muted,
  });
  return top - LOGO_H - HEADER_PAD_BOTTOM;
}

/* ── Summary strip ─────────────────────────────────────────────────────── */

const CELL_RATIOS = [1.1, 1.6, 1, 1.1] as const;
const CELL_PAD_X = 12;
const CELL_PAD_Y = 10.5;
const VALUE_SIZE = 9.4;
const VALUE_LINE_H = 11.5;
const MAX_VALUE_LINES = 3;

interface CellLine { text: string; size: number; bold: boolean; color: RGB; height: number }
interface Cell { label: string; lines: CellLine[] }

/** `text` wrapped to `width`, capped at three lines (the last cut with an ellipsis). */
function valueLines(text: string, font: PDFFont, size: number, width: number, bold: boolean): CellLine[] {
  const wrapped = wrapText(text || '-', font, size, width);
  const kept = wrapped.slice(0, MAX_VALUE_LINES);
  if (wrapped.length > MAX_VALUE_LINES) {
    kept[MAX_VALUE_LINES - 1] = fitToWidth(`${kept[MAX_VALUE_LINES - 1]} ${wrapped.slice(MAX_VALUE_LINES).join(' ')}`, font, size, width);
  }
  return kept.map((line) => ({ text: line, size, bold, color: text ? EXEC.charcoal : EXEC.faint, height: VALUE_LINE_H }));
}

function summaryCells(ctx: ExecCtx, widths: number[]): Cell[] {
  const { form, template, fonts } = ctx;
  const leg = rentalLegOf(template.id) ?? 'open';
  const inner = (i: number) => widths[i] - CELL_PAD_X * 2;
  const plate = answer(form, 'details.vehicleRegNo') || form.vehicleNumber || '';
  const hirer = answer(form, 'details.hirer');
  const company = form.company?.trim() ?? '';
  const date = answer(form, `${leg}.date`);
  const time = answer(form, `${leg}.time`);

  const hirerLines = valueLines(hirer, fonts.bold, VALUE_SIZE, inner(2), true);
  if (company && company.toLowerCase() !== hirer.toLowerCase()) {
    hirerLines.push(...wrapText(company, fonts.regular, 7.5, inner(2)).map((text) => ({
      text, size: 7.5, bold: false, color: EXEC.muted, height: 10,
    })));
  }
  const when: CellLine[] = [
    { text: date ? formatVoucherDate(date) : '-', size: VALUE_SIZE, bold: true, color: date ? EXEC.charcoal : EXEC.faint, height: VALUE_LINE_H },
    ...(time ? [{ text: time, size: 8.25, bold: false, color: EXEC.muted, height: 10 }] : []),
  ];
  return [
    { label: 'Vehicle', lines: [{ text: fitToWidth(plate || '-', fonts.bold, 14, inner(0)), size: 14, bold: true, color: EXEC.charcoal, height: 15 }] },
    { label: 'Make / model', lines: valueLines(answer(form, 'details.makeModel'), fonts.bold, VALUE_SIZE - 0.4, inner(1), true) },
    { label: 'Hirer', lines: hirerLines },
    { label: leg === 'close' ? 'Returned' : 'Handed over', lines: when },
  ];
}

/** Panel with VEHICLE / MAKE / MODEL / HIRER / HANDED OVER (or RETURNED); a Close adds its Open link line. */
function drawSummary(ctx: ExecCtx, top: number): number {
  const { page, fonts } = ctx;
  const total = CELL_RATIOS.reduce((sum, r) => sum + r, 0);
  const widths = CELL_RATIOS.map((r) => (CONTENT_W * r) / total);
  const cells = summaryCells(ctx, widths);
  const contentH = Math.max(...cells.map((c) => c.lines.reduce((sum, l) => sum + l.height, 0)));
  const height = CELL_PAD_Y * 2 + LABEL_SIZE + 5 + contentH;
  const bottom = top - height;

  drawRoundedBox(page, MARGIN, bottom, CONTENT_W, height, { fill: EXEC.panel, border: EXEC.border });
  let x = MARGIN;
  cells.forEach((cell, index) => {
    if (index > 0) page.drawLine({ start: { x, y: bottom }, end: { x, y: top }, thickness: HAIRLINE, color: EXEC.border });
    const labelY = top - CELL_PAD_Y - LABEL_SIZE + 1;
    drawLabel(page, fonts, cell.label, x + CELL_PAD_X, labelY);
    let y = labelY - 5;
    for (const line of cell.lines) {
      y -= line.height;
      page.drawText(safeLine(line.text), {
        x: x + CELL_PAD_X, y: y + (line.height - line.size) * 0.35, size: line.size, font: line.bold ? fonts.bold : fonts.regular, color: line.color,
      });
    }
    x += widths[index];
  });

  const link = openLinkLine(ctx.template, ctx.form);
  if (link === null) return bottom;
  page.drawText(fitToWidth(link, fonts.regular, 8, CONTENT_W), { x: MARGIN, y: bottom - 13, size: 8, font: fonts.regular, color: EXEC.muted });
  return bottom - 17;
}

/* ── Continuation header ───────────────────────────────────────────────── */

const CONT_BASELINE = PAGE_H - TOP_H - 16;

/** Top bars, `GOLDBELL CAR RENTAL · VF-…` (page number added by the footer pass), the details line. */
function drawContinuationHeader(ctx: ExecCtx): number {
  const { page, fonts, form, template } = ctx;
  drawTracked(page, `GOLDBELL CAR RENTAL · ${form.voucherNo}`, MARGIN, CONT_BASELINE, {
    size: 8, font: fonts.bold, color: EXEC.charcoal, tracking: 0.8,
  });
  let ruleY = CONT_BASELINE - 8;
  const details = detailsStripText(template, form.formData);
  if (details !== '') {
    page.drawText(fitToWidth(details, fonts.regular, 7.5, CONTENT_W), {
      x: MARGIN, y: CONT_BASELINE - 13, size: 7.5, font: fonts.regular, color: EXEC.muted,
    });
    ruleY = CONT_BASELINE - 20;
  }
  drawRule(page, MARGIN, PAGE_W - MARGIN, ruleY, HAIRLINE, EXEC.border);
  return ruleY;
}

/** Page frame + header; leaves `ctx.y` where the content starts. */
export function drawExecutiveHeader(ctx: ExecCtx, continuation: boolean): void {
  drawTopBars(ctx.page);
  if (continuation) {
    ctx.y = drawContinuationHeader(ctx) - 18;
    return;
  }
  ctx.y = drawSummary(ctx, drawMasthead(ctx)) - 20;
}

/* ── Footer ────────────────────────────────────────────────────────────── */

const FOOTER_RULE_Y = 42;
const FOOTER_TEXT_Y = 28;
const JOB_CHARS = 12;

export function footerLeftText(form: VehicleVoucherForm): string {
  const company = TENANT.legalName.toUpperCase();
  if (!form.jobId) return company;
  const job = form.jobId.length > JOB_CHARS ? `${form.jobId.slice(0, JOB_CHARS)}…` : form.jobId;
  return `${company} · JOB ${job}`;
}

/** Footer on every page and the page number on every continuation header — after layout, when the count is known. */
export function renderExecutiveFooters(pages: readonly PDFPage[], fonts: Fonts, form: VehicleVoucherForm): void {
  const style: TextStyle = { size: 7, font: fonts.regular, color: EXEC.faint, tracking: 0.4 };
  const left = footerLeftText(form);
  pages.forEach((page, index) => {
    const label = `Page ${index + 1} of ${pages.length}`;
    drawRule(page, MARGIN, PAGE_W - MARGIN, FOOTER_RULE_Y, HAIRLINE, EXEC.border);
    drawTracked(page, left, MARGIN, FOOTER_TEXT_Y, style);
    drawTrackedRight(page, `${form.voucherNo} · ${label}`, PAGE_W - MARGIN, FOOTER_TEXT_Y, style);
    if (index > 0) {
      drawTrackedRight(page, label, PAGE_W - MARGIN, CONT_BASELINE, { size: 7.5, font: fonts.regular, color: EXEC.muted });
    }
  });
}
