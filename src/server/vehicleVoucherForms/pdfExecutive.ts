/**
 * Executive look for voucher PDFs (rental voucher split, 2026-12-10, mockup A):
 * the palette, the page frame (top bars, masthead, summary strip, continuation
 * header, footer) and the small drawing primitives the stage body
 * (pdfExecutiveStage.ts) shares. pdf.ts branches into these when
 * {@link isExecutiveLook} says so: every rental, Vehicle Exchange and Service
 * Breakdown form (part 2, 2026-12-14). Pre-Open keeps the house style. What
 * the strip says per form is in pdfExecutiveSummary.ts.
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
import type { VehicleVoucherForm, VoucherCategory, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { TENANT } from '@/lib/tenant';
import { CONTENT_W, MARGIN, PAGE_H, PAGE_W, formatStamp, safeLine, type Fonts } from '@/server/pdf/houseStyle';
import { wrapText } from './conditionBlock';
import { detailsStripText, fitToWidth } from './pdfDetailsStrip';
import { SUMMARY_PAD_X, executiveSummaryOf, type ExecSummary, type SummaryRow, type SummaryTone } from './pdfExecutiveSummary';

export { FOLLOWS_OPEN_TEXT, NO_OPEN_TEXT, formatVoucherDate, openLinkLine } from './pdfExecutiveSummary';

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

const EXECUTIVE_CATEGORIES: readonly VoucherCategory[] = ['RENTAL', 'EXCHANGE', 'BREAKDOWN'];

/** True for rental, exchange and breakdown forms; keyed on the category so derived (trimmed, extended) templates follow. */
export function isExecutiveLook(template: VoucherTemplate): boolean {
  return EXECUTIVE_CATEGORIES.includes(template.category);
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
  /** Eyebrow, strip and the keys the strip prints; null outside the Executive look. */
  summary: ExecSummary | null;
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

/** `Passenger vehicle · Issued 09 Dec 2026, 08:56`; a form for every class (Service Breakdown) names no class. */
function issuedLine(template: VoucherTemplate, form: VehicleVoucherForm): string {
  const vehicleClass = template.vehicleClass === null ? '' : template.vehicleClass === 'COMMERCIAL' ? 'Commercial vehicle' : 'Passenger vehicle';
  const stamp = formatStamp(form.createdAt);
  return [vehicleClass, stamp ? `Issued ${stamp}` : ''].filter((bit) => bit !== '').join(' · ');
}

/** Logo, company block left; form eyebrow, VF number, class + issued right. Returns the header's bottom. */
function drawMasthead(ctx: ExecCtx, summary: ExecSummary): number {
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
  drawTrackedRight(page, summary.eyebrow, right, top - 8, { size: 7.5, font: fonts.bold, color: EXEC.goldText, tracking: 1.35 });
  drawTrackedRight(page, form.voucherNo, right, top - 28, { size: 19.5, font: fonts.bold, color: EXEC.charcoal, tracking: 0.4 });
  const issued = issuedLine(template, form);
  if (issued !== '') drawTrackedRight(page, issued, right, top - 40, { size: 8, font: fonts.regular, color: EXEC.muted });
  return top - LOGO_H - HEADER_PAD_BOTTOM;
}

/* ── Summary strip ─────────────────────────────────────────────────────── */

const CELL_PAD_Y = 10.5;
const TONE: Record<SummaryTone, RGB> = { ink: EXEC.charcoal, muted: EXEC.muted, faint: EXEC.faint };

const rowHeight = (row: SummaryRow): number =>
  CELL_PAD_Y * 2 + LABEL_SIZE + 5 + Math.max(...row.cells.map((c) => c.lines.reduce((sum, l) => sum + l.height, 0)));

function drawSummaryRow(page: PDFPage, fonts: Fonts, row: SummaryRow, top: number, bottom: number): void {
  let x = MARGIN;
  row.cells.forEach((cell, index) => {
    if (index > 0) page.drawLine({ start: { x, y: bottom }, end: { x, y: top }, thickness: HAIRLINE, color: EXEC.border });
    const labelY = top - CELL_PAD_Y - LABEL_SIZE + 1;
    drawLabel(page, fonts, cell.label, x + SUMMARY_PAD_X, labelY);
    let y = labelY - 5;
    for (const line of cell.lines) {
      y -= line.height;
      page.drawText(safeLine(line.text), {
        x: x + SUMMARY_PAD_X, y: y + (line.height - line.size) * 0.35, size: line.size, font: line.bold ? fonts.bold : fonts.regular, color: TONE[line.tone],
      });
    }
    x += row.widths[index];
  });
}

/** The warm panel of labelled values under the masthead (one or two rows), then the strip's note line. */
function drawSummary(ctx: ExecCtx, summary: ExecSummary, top: number): number {
  const { page, fonts } = ctx;
  const heights = summary.rows.map(rowHeight);
  const height = heights.reduce((sum, h) => sum + h, 0);
  const bottom = top - height;

  drawRoundedBox(page, MARGIN, bottom, CONTENT_W, height, { fill: EXEC.panel, border: EXEC.border });
  let rowTop = top;
  summary.rows.forEach((row, index) => {
    if (index > 0) drawRule(page, MARGIN, MARGIN + CONTENT_W, rowTop, HAIRLINE, EXEC.border);
    drawSummaryRow(page, fonts, row, rowTop, rowTop - heights[index]);
    rowTop -= heights[index];
  });

  if (summary.note === null) return bottom;
  page.drawText(fitToWidth(summary.note, fonts.regular, 8, CONTENT_W), { x: MARGIN, y: bottom - 13, size: 8, font: fonts.regular, color: EXEC.muted });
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
  const summary = ctx.summary ?? executiveSummaryOf(ctx.template, ctx.form, ctx.fonts);
  ctx.y = drawSummary(ctx, summary, drawMasthead(ctx, summary)) - 20;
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
