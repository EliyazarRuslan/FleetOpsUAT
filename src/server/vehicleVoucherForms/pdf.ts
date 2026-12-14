/**
 * Voucher PDF renderer — paints a {@link VehicleVoucherForm} onto the layout
 * described by its {@link VoucherTemplate}, in the Goldbell house style: charcoal
 * masthead with the group mark, cream section headers with a gold accent, boxed
 * field cells, signature cards, the linked job's photos, and the footnotes.
 *
 * The visual language mirrors the mobile voucher form (`VoucherSectionCard` /
 * `SignatureSlotCard`) so the printed document and the phone screen read as one
 * product. Colours are literal `rgb()` mirrors of the design tokens in
 * `globals.css` — pdf-lib has no CSS variables.
 *
 * Option fields still print the whole scale with the chosen value emphasised,
 * which is what the CCR circles on the paper original.
 *
 * Rental, Vehicle Exchange and Service Breakdown forms print in the Executive
 * look instead (pdfExecutive.ts / pdfExecutiveStage.ts; one-leg rentals since
 * 2026-12-10, the rest since 2026-12-14): thin branches below hand the
 * masthead, stage body, section headings and footer to those files; the
 * condition block and the photo sheet are drawn here for both looks. Pre-Open
 * still prints in the house style.
 *
 * No DB. Signature and photo bytes come from an injected loader so the renderer
 * stays testable; the default resolves app-relative `/uploads/…` paths off disk
 * (see {@link defaultVoucherImageLoader}).
 */
import fs from 'node:fs/promises';
import { isVideoUrl } from '@/lib/mediaKind';
import { closedOnOf } from '@/lib/vehicleVouchers/rentalLegs';
import path from 'node:path';
import { fileStorageRoot, runtimeRoot } from '@/lib/runtimeRoots';
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import {
  type VehicleVoucherForm,
  type VoucherField,
  type VoucherSection,
  type VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import { detailVisible, fieldIsFlagged } from '@/lib/vehicleVouchers/stages';
import { normalizeVoucherFormData } from '@/lib/vehicleVouchers/normalize';

import {
  CHARCOAL, CONTENT_W, CREAM, FAINT, GOLD, GOLD_DEEP, GOLD_RULE_H, INK, MARGIN, MUTED, ON_DARK_MUTED,
  PAGE_H, PAGE_W, SUCCESS, WARM_BORDER, WHITE, ADDRESS_LINES,
  drawBrandMarkOn, embedBrandMark, formatStamp, plateY, renderPageNumbers, rightAlignedX, safeLine,
  type Fonts,
} from '@/server/pdf/houseStyle';
import type { ConditionDetailDto, ConditionDto } from '@/server/vehicleCondition/rows';
import { renderConditionBlock } from './conditionBlock';
import { buildConditionModel, type ConditionBlockModel } from './conditionModel';
import { loadPdfPhotos } from './pdfPhotoScale';
import { drawWatermark } from './pdfWatermark';
import { detailsStripText, fitSignatureName, fitToWidth } from './pdfDetailsStrip';
import { isChecklistRow, isOptionField, optionsFor, valueText } from './pdfFieldValues';
import { drawExecutiveHeader, renderExecutiveFooters, isExecutiveLook } from './pdfExecutive';
import { executiveSummaryOf, type ExecSummary } from './pdfExecutiveSummary';
import { renderExecHeading, renderExecutiveSection, stageReadingsOf, type StageReadings } from './pdfExecutiveStage';
/* ── Geometry ──────────────────────────────────────────────────────────── */

const COL_GAP = 16;
const COL_W = (CONTENT_W - COL_GAP) / 2;
/** Start a new page once the cursor drops below this. */
const BOTTOM_LIMIT = 90;
const HEADER_H = 92;
const HEADER_CONT_H = 42;
/** Cream identity band under the masthead (vehicle / company / job). */
const IDENTITY_H = 22;
/** Cream details strip under the continuation header (hirer / vehicle on every later page). */
const DETAILS_STRIP_H = 18;
const DETAILS_STRIP_SIZE = 7.5;

/* ── Styled text runs ──────────────────────────────────────────────────── */

interface Run {
  text: string;
  bold?: boolean;
  color?: RGB;
  /** Thin rule under the run (a chosen problem answer on a checklist row). */
  underline?: boolean;
}

interface LineItem {
  text: string;
  font: PDFFont;
  color: RGB;
  width: number;
  underline?: boolean;
}

function fontFor(run: Run, fonts: Fonts): PDFFont {
  return run.bold ? fonts.bold : fonts.regular;
}

/**
 * Greedy word wrap across styled runs. Runs keep their styling when a line
 * breaks inside them; a single word longer than `maxWidth` gets its own line.
 */
function layoutRuns(
  runs: Run[],
  fonts: Fonts,
  size: number,
  maxWidth: number,
): LineItem[][] {
  const lines: LineItem[][] = [];
  let line: LineItem[] = [];
  let lineWidth = 0;

  const push = () => {
    if (line.length > 0) lines.push(line);
    line = [];
    lineWidth = 0;
  };

  for (const run of runs) {
    const font = fontFor(run, fonts);
    const color = run.color ?? INK;
    const underline = run.underline === true;
    // Split keeping the spaces so runs can abut without losing separation.
    const tokens = safeLine(run.text).split(/(\s+)/).filter((t) => t !== '');

    for (const token of tokens) {
      const width = font.widthOfTextAtSize(token, size);
      const isSpace = /^\s+$/.test(token);

      if (isSpace) {
        if (line.length === 0) continue; // no leading spaces
        line.push({ text: token, font, color, width, underline });
        lineWidth += width;
        continue;
      }

      if (lineWidth + width > maxWidth && line.length > 0) push();
      line.push({ text: token, font, color, width, underline });
      lineWidth += width;
    }
  }
  push();

  return lines;
}

const UNDERLINE_DROP = 1.5;
const UNDERLINE_W = 0.6;

function drawLines(
  page: PDFPage,
  lines: LineItem[][],
  x: number,
  topY: number,
  size: number,
  lineHeight: number,
): number {
  let y = topY;
  for (const line of lines) {
    let cursor = x;
    for (const [index, item] of line.entries()) {
      // A space joins two underlined words; a trailing one is left bare.
      const next = line[index + 1];
      if (item.underline && (item.text.trim() !== '' || next?.underline)) {
        page.drawLine({
          start: { x: cursor, y: y - UNDERLINE_DROP },
          end: { x: cursor + item.width, y: y - UNDERLINE_DROP },
          thickness: UNDERLINE_W,
          color: item.color,
        });
      }
      if (item.text.trim() !== '') {
        page.drawText(item.text, {
          x: cursor,
          y,
          size,
          font: item.font,
          color: item.color,
        });
      }
      cursor += item.width;
    }
    y -= lineHeight;
  }
  return topY - y;
}

/* ── Values ────────────────────────────────────────────────────────────── */

/** Placeholder inside an unfilled field box — the boxes carry the "fill me" cue. */
const BLANK = '-';

/**
 * Every printed option, the chosen one in black and the rest light gray — the
 * paper form prints the whole scale and the CCR circles one. Every chosen
 * answer is bold; on checklist rows a chosen flagged (problem) choice is also
 * underlined, so it survives a grey-scale photocopy.
 */
function optionRuns(field: VoucherField, chosen: string): Run[] {
  const options = optionsFor(field);
  if (options.length === 0) return [{ text: chosen || BLANK, color: chosen ? INK : FAINT }];

  const runs: Run[] = [];
  options.forEach((option, index) => {
    if (index > 0) runs.push({ text: ' / ', color: FAINT });
    const picked = chosen !== '' && option.toLowerCase() === chosen.toLowerCase();
    const underline = picked && isChecklistRow(field) && fieldIsFlagged(field, option);
    runs.push({ text: option, bold: picked, color: picked ? INK : FAINT, ...(underline ? { underline } : {}) });
  });
  return runs;
}

function fieldRuns(field: VoucherField, form: VehicleVoucherForm, sectionKey: string): Run[] {
  const raw = valueText(form.formData[`${sectionKey}.${field.key}`]);

  if (isOptionField(field)) {
    const runs = optionRuns(field, raw);
    if (field.kind === 'selectDetail') {
      const detail = valueText(form.formData[`${sectionKey}.${field.key}.detail`]);
      // The detail belongs to the answer: it prints only while that answer asks
      // for it (a stale detail from an earlier choice stays out) and only with text.
      if (detailVisible(field, form.formData[`${sectionKey}.${field.key}`]) && detail.trim() !== '') {
        const label = field.detailLabel ? `${field.detailLabel}: ` : '';
        runs.push({ text: ` - ${label}${detail}`, color: INK });
      }
    }
    return runs;
  }

  if (raw.trim() === '') return [{ text: BLANK, color: FAINT }];
  return [{ text: raw, color: INK }];
}

/* ── Render context ────────────────────────────────────────────────────── */

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  fonts: Fonts;
  template: VoucherTemplate;
  form: VehicleVoucherForm;
  /** Goldbell group mark for the masthead; null when the asset is missing. */
  logo: PDFImage | null;
  /** Vehicle condition block per section key (empty map = no conditions). */
  conditionModels: ReadonlyMap<string, ConditionBlockModel>;
  /** Pre-embedded condition photos by url. */
  conditionImages: ReadonlyMap<string, PDFImage>;
  /** Section keys printed as one "pending" line instead of their content. */
  pendingSections: ReadonlySet<string>;
  /** Executive look (pdfExecutive.ts) instead of the house style. */
  executive: boolean;
  /** The Executive eyebrow, summary strip and the keys it prints; null in the house style. */
  summary: ExecSummary | null;
  /** Each stage's odometer / fuel from its condition (Executive readings box). */
  readings: ReadonlyMap<string, StageReadings>;
}

function drawBrandMark(
  ctx: Ctx,
  plateY: number,
  plateW: number,
  plateH: number,
): number {
  return drawBrandMarkOn(ctx.page, ctx.logo, plateY, plateW, plateH);
}

function drawContinuationHeader(ctx: Ctx): void {
  const { page, fonts, template, form } = ctx;
  const plateRight = drawBrandMark(ctx, plateY(HEADER_CONT_H, 30), 26, 30);
  const textX = plateRight === MARGIN ? MARGIN : plateRight + 10;
  const tag = `${form.voucherNo} (continued)`;

  page.drawText(safeLine(template.title), {
    x: textX, y: PAGE_H - 24, size: 8.5, font: fonts.bold, color: WHITE,
  });
  page.drawText(safeLine(tag), {
    x: rightAlignedX(tag, fonts.bold, 8),
    y: PAGE_H - 24, size: 8, font: fonts.bold, color: GOLD,
  });
}

function drawMasthead(ctx: Ctx): void {
  const { page, fonts, template, form } = ctx;
  const plateRight = drawBrandMark(ctx, plateY(HEADER_H, 56), 48, 56);
  const textX = plateRight === MARGIN ? MARGIN : plateRight + 12;

  page.drawText('GOLDBELL CAR RENTAL', {
    x: textX, y: PAGE_H - 33, size: 14, font: fonts.bold, color: WHITE,
  });
  ADDRESS_LINES.forEach((line, index) => {
    page.drawText(safeLine(line), {
      x: textX, y: PAGE_H - 48 - index * 10, size: 6.5, font: fonts.regular,
      color: ON_DARK_MUTED,
    });
  });

  // Right rail: what this document is, then its number, then when it was raised.
  page.drawText(safeLine(template.title), {
    x: rightAlignedX(template.title, fonts.bold, 9.5),
    y: PAGE_H - 30, size: 9.5, font: fonts.bold, color: GOLD,
  });
  page.drawText(safeLine(form.voucherNo), {
    x: rightAlignedX(form.voucherNo, fonts.bold, 15),
    y: PAGE_H - 49, size: 15, font: fonts.bold, color: WHITE,
  });
  const stamp = formatStamp(form.createdAt);
  if (stamp !== '') {
    page.drawText(safeLine(stamp), {
      x: rightAlignedX(stamp, fonts.regular, 7),
      y: PAGE_H - 61, size: 7, font: fonts.regular, color: ON_DARK_MUTED,
    });
  }
}

/**
 * Cream band under the masthead carrying the vehicle / company / job the
 * voucher belongs to. Returns the band's bottom edge, or the masthead's when
 * there is nothing to show.
 */
function drawIdentityBand(ctx: Ctx, top: number): number {
  const bits = [
    ctx.form.vehicleNumber ? `VEHICLE ${ctx.form.vehicleNumber}` : '',
    ctx.form.company ?? '',
    ctx.form.jobId ? `JOB ${ctx.form.jobId}` : '',
  ].filter((bit) => bit !== '');
  if (bits.length === 0) return top;

  const bottom = top - IDENTITY_H;
  ctx.page.drawRectangle({
    x: 0, y: bottom, width: PAGE_W, height: IDENTITY_H, color: CREAM,
  });
  ctx.page.drawLine({
    start: { x: 0, y: bottom },
    end: { x: PAGE_W, y: bottom },
    thickness: 0.6,
    color: WARM_BORDER,
  });
  ctx.page.drawText(safeLine(bits.join('   ·   ')), {
    x: MARGIN, y: bottom + 7.5, size: 8, font: ctx.fonts.bold, color: CHARCOAL,
  });
  return bottom;
}

/**
 * The voucher's filled details under a continuation header, so every page
 * names its hirer and vehicle. Returns the strip's bottom edge, or `top`
 * when every detail is blank (nothing drawn).
 */
function drawDetailsStrip(ctx: Ctx, top: number): number {
  const text = detailsStripText(ctx.template, ctx.form.formData);
  if (text === '') return top;
  const bottom = top - DETAILS_STRIP_H;
  ctx.page.drawRectangle({ x: 0, y: bottom, width: PAGE_W, height: DETAILS_STRIP_H, color: CREAM });
  ctx.page.drawLine({ start: { x: 0, y: bottom }, end: { x: PAGE_W, y: bottom }, thickness: 0.6, color: WARM_BORDER });
  ctx.page.drawText(fitToWidth(text, ctx.fonts.regular, DETAILS_STRIP_SIZE, CONTENT_W), {
    x: MARGIN, y: bottom + 6, size: DETAILS_STRIP_SIZE, font: ctx.fonts.regular, color: CHARCOAL,
  });
  return bottom;
}

function drawHeader(ctx: Ctx, continuation: boolean): void {
  if (ctx.executive) {
    drawExecutiveHeader(ctx, continuation);
    return;
  }
  const height = continuation ? HEADER_CONT_H : HEADER_H;

  ctx.page.drawRectangle({
    x: 0, y: PAGE_H - height, width: PAGE_W, height, color: CHARCOAL,
  });
  // Gold rule along the bottom edge — the app's band signature.
  ctx.page.drawRectangle({
    x: 0, y: PAGE_H - height, width: PAGE_W, height: GOLD_RULE_H, color: GOLD,
  });

  if (continuation) {
    drawContinuationHeader(ctx);
    // The cursor starts under the strip, so ensureSpace's bottom check stays exact for the taller header.
    ctx.y = drawDetailsStrip(ctx, PAGE_H - height) - 18;
    return;
  }

  drawMasthead(ctx);
  ctx.y = drawIdentityBand(ctx, PAGE_H - height) - 18;
}

function addPage(ctx: Ctx, continuation: boolean): void {
  const page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.page = page;
  ctx.pages.push(page);
  drawHeader(ctx, continuation);
}

function ensureSpace(ctx: Ctx, needed: number): void {
  if (ctx.y - needed < BOTTOM_LIMIT) addPage(ctx, true);
}

/* ── Field cells ───────────────────────────────────────────────────────── */

const LABEL_SIZE = 8;
const VALUE_SIZE = 10;
const VALUE_LINE_H = 12;
const CELL_GAP = 10;
/** Gap between a cell's label and the top of its value box. */
const LABEL_GAP = 6;
const BOX_PAD_X = 7;
const BOX_PAD_Y = 6;
const BOX_MIN_H = 22;
const TEXTAREA_MIN_H = 42;

/** Fields that need the full content width rather than one of two columns. */
function isFullWidth(field: VoucherField, fonts: Fonts): boolean {
  if (field.kind === 'textarea') return true;
  if (field.kind === 'fuel' || field.kind === 'ev') return true;
  if (field.half) return false;
  if (!isOptionField(field)) return false;

  // A select whose printed options don't fit a half column gets the full width.
  const width = optionsFor(field).reduce(
    (sum, option) => sum + fonts.regular.widthOfTextAtSize(safeLine(`${option} / `), VALUE_SIZE),
    0,
  );
  return width > COL_W - BOX_PAD_X * 2;
}

/**
 * Draw (or, with `draw: false`, only measure) one field cell: a small muted
 * label over a white, warm-bordered value box — the mobile form's input cell
 * in print. Returns the height consumed below `topY`.
 */
function renderField(
  ctx: Ctx,
  field: VoucherField,
  sectionKey: string,
  x: number,
  width: number,
  topY: number,
  draw: boolean,
): number {
  const { page, fonts, form } = ctx;
  const boxTop = topY - LABEL_SIZE - LABEL_GAP;
  const innerW = width - BOX_PAD_X * 2;
  const isNote = field.kind === 'textarea';
  const textSize = isNote ? VALUE_SIZE - 0.5 : VALUE_SIZE;
  const lineHeight = isNote ? 11 : VALUE_LINE_H;

  let lines: LineItem[][];
  if (isNote) {
    const raw = valueText(form.formData[`${sectionKey}.${field.key}`]);
    const paragraphs = raw === '' ? [''] : raw.split(/\r?\n/);
    lines = paragraphs.flatMap((paragraph) =>
      paragraph.trim() === ''
        ? [[] as LineItem[]]
        : layoutRuns([{ text: paragraph, color: INK }], fonts, textSize, innerW),
    );
  } else {
    lines = layoutRuns(fieldRuns(field, form, sectionKey), fonts, textSize, innerW);
  }

  const boxHeight = Math.max(
    isNote ? TEXTAREA_MIN_H : BOX_MIN_H,
    lines.length * lineHeight + BOX_PAD_Y * 2,
  );

  if (draw) {
    page.drawText(safeLine(field.label.toUpperCase()), {
      x, y: topY - LABEL_SIZE, size: LABEL_SIZE - 1, font: fonts.bold, color: MUTED,
    });
    page.drawRectangle({
      x, y: boxTop - boxHeight, width, height: boxHeight,
      color: WHITE, borderColor: WARM_BORDER, borderWidth: 0.7,
    });
    drawLines(
      page,
      lines,
      x + BOX_PAD_X,
      boxTop - BOX_PAD_Y - textSize + 2,
      textSize,
      lineHeight,
    );
  }

  return LABEL_SIZE + LABEL_GAP + boxHeight + CELL_GAP;
}

function renderFieldRow(
  ctx: Ctx,
  fields: VoucherField[],
  sectionKey: string,
  fullWidth: boolean,
): void {
  const width = fullWidth ? CONTENT_W : COL_W;
  const heights = fields.map((field, index) =>
    renderField(ctx, field, sectionKey, MARGIN + index * (COL_W + COL_GAP), width, ctx.y, false),
  );
  const rowHeight = Math.max(...heights);

  ensureSpace(ctx, rowHeight);
  fields.forEach((field, index) => {
    renderField(ctx, field, sectionKey, MARGIN + index * (COL_W + COL_GAP), width, ctx.y, true);
  });
  ctx.y -= rowHeight;
}

/* ── Signatures ────────────────────────────────────────────────────────── */

export type VoucherImageLoader = (url: string) => Promise<Buffer | null>;

const SIG_CARD_W = COL_W;
const SIG_CARD_H = 102;
/** Inner white well the captured signature is drawn into. */
const SIG_WELL_H = 50;
const SIG_PAD = 8;

/**
 * Which pdf-lib embedder a byte buffer needs, by magic bytes rather than by
 * file extension — mobile photo URLs (`/api/uploads/<id>`) carry no extension.
 * Returns null for anything that isn't a JPEG or PNG.
 */
function sniffImageKind(bytes: Buffer): 'jpg' | 'png' | null {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    return 'png';
  }
  return null;
}

/**
 * Embed image bytes, or null when they are neither JPEG nor PNG or the decode
 * fails. A bad image degrades to an empty well — it never loses the voucher.
 */
async function embedImage(
  doc: PDFDocument,
  bytes: Buffer,
  context: string,
): Promise<PDFImage | null> {
  const kind = sniffImageKind(bytes);
  if (kind === null) {
    console.error(`[voucher-pdf] ${context}: unrecognised image format`);
    return null;
  }
  try {
    return kind === 'jpg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
  } catch (error) {
    console.error(`[voucher-pdf] ${context}: embed failed:`, error);
    return null;
  }
}

/** Centre an image inside a box, never upscaling past its natural size. */
function drawContained(
  page: PDFPage,
  image: PDFImage,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
): void {
  const scale = Math.min(boxW / image.width, boxH / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, {
    x: x + (boxW - width) / 2,
    y: y + (boxH - height) / 2,
    width,
    height,
  });
}

/**
 * One signature card: slot label and signed state on top, the captured
 * signature in a white well, printed name and timestamp underneath — the
 * `SignatureSlotCard` layout from the phone, in print.
 */
function drawSignatureCard(
  ctx: Ctx,
  slot: VoucherSection['signatures'][number],
  signature: VehicleVoucherForm['signatures'][number] | undefined,
  image: PDFImage | null,
  x: number,
  top: number,
): void {
  const { page, fonts } = ctx;

  page.drawRectangle({
    x, y: top - SIG_CARD_H, width: SIG_CARD_W, height: SIG_CARD_H,
    color: CREAM, borderColor: WARM_BORDER, borderWidth: 0.7,
  });

  page.drawText(safeLine(slot.label.toUpperCase()), {
    x: x + SIG_PAD, y: top - 14, size: 6.5, font: fonts.bold, color: MUTED,
  });
  const state = signature
    ? 'SIGNED'
    : slot.required ? 'REQUIRED' : 'NOT SIGNED';
  const stateColor = signature ? SUCCESS : slot.required ? GOLD_DEEP : FAINT;
  const stateW = fonts.bold.widthOfTextAtSize(state, 6);
  page.drawText(state, {
    x: x + SIG_CARD_W - SIG_PAD - stateW,
    y: top - 14, size: 6, font: fonts.bold, color: stateColor,
  });

  const wellTop = top - 20;
  const wellW = SIG_CARD_W - SIG_PAD * 2;
  page.drawRectangle({
    x: x + SIG_PAD, y: wellTop - SIG_WELL_H, width: wellW, height: SIG_WELL_H,
    color: WHITE, borderColor: WARM_BORDER, borderWidth: 0.6,
  });
  if (image) {
    drawContained(page, image, x + SIG_PAD + 4, wellTop - SIG_WELL_H + 4, wellW - 8, SIG_WELL_H - 8);
  }

  const nameY = wellTop - SIG_WELL_H - 13;
  const printed = fitSignatureName(signature?.name || BLANK, fonts.bold, 8.5, SIG_CARD_W - SIG_PAD * 2);
  page.drawText(printed.text, {
    x: x + SIG_PAD, y: nameY, size: printed.size, font: fonts.bold, color: INK,
  });
  const stamp = signature ? formatStamp(signature.signedAt) : '';
  if (stamp !== '') {
    page.drawText(safeLine(stamp), {
      x: x + SIG_PAD, y: nameY - 10, size: 6.5, font: fonts.regular, color: FAINT,
    });
  }
}

async function renderSignatures(
  ctx: Ctx,
  section: VoucherSection,
  loadImage: VoucherImageLoader,
): Promise<void> {
  if (section.signatures.length === 0) return;

  const bySlot = new Map(ctx.form.signatures.map((s) => [s.slotKey, s]));

  for (let index = 0; index < section.signatures.length; index += 2) {
    const pair = section.signatures.slice(index, index + 2);
    ensureSpace(ctx, SIG_CARD_H);
    const topY = ctx.y;

    for (const [column, slot] of pair.entries()) {
      const signature = bySlot.get(slot.key);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- resolves from the renderVoucherPdf prefetch cache; embeds must follow layout order on the shared pdf-lib doc
      const bytes = signature ? await loadImage(signature.url).catch(() => null) : null;
      const image = bytes
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- pdf-lib embeds register on the shared doc in layout order; the bytes are already cached
        ? await embedImage(ctx.doc, bytes, `signature ${slot.key}`)
        : null;
      drawSignatureCard(
        ctx,
        slot,
        signature,
        image,
        MARGIN + column * (SIG_CARD_W + COL_GAP),
        topY,
      );
    }

    ctx.y -= SIG_CARD_H + 8;
  }
}

/* ── Sections ──────────────────────────────────────────────────────────── */

/** Cream header band with a gold left accent — the mobile section card's crown. */
const SECTION_BAR_H = 21;

/** Group heading ("Form 1 · Customer vehicle") printed above the first bar of a group. */
const GROUP_HEADING_H = 20;
const GROUP_HEADING_SIZE = 10;

function renderGroupHeading(ctx: Ctx, group: string): void {
  ctx.page.drawText(safeLine(group), {
    x: MARGIN, y: ctx.y - GROUP_HEADING_SIZE, size: GROUP_HEADING_SIZE, font: ctx.fonts.bold, color: GOLD_DEEP,
  });
  ctx.y -= GROUP_HEADING_H;
}

/**
 * `index` is the block's 1-based position, printed in a gold chip the way
 * `VoucherSectionCard` numbers its blocks on the phone. `group` draws a heading
 * above the bar; `subtitle` follows the title in the bar's secondary style.
 */
function renderSectionBar(
  ctx: Ctx,
  title: string,
  index: number,
  extras: { group?: string; subtitle?: string } = {},
): void {
  if (ctx.executive) {
    renderExecHeading(ctx, (needed) => ensureSpace(ctx, needed), title, extras.subtitle);
    ctx.y -= 14;
    return;
  }
  // The heading and the bar after it move together: never a heading alone at a page foot.
  ensureSpace(ctx, SECTION_BAR_H + 30 + (extras.group ? GROUP_HEADING_H : 0));
  if (extras.group) renderGroupHeading(ctx, extras.group);
  const barY = ctx.y - SECTION_BAR_H;
  ctx.page.drawRectangle({
    x: MARGIN, y: barY, width: CONTENT_W, height: SECTION_BAR_H,
    color: CREAM, borderColor: WARM_BORDER, borderWidth: 0.7,
  });
  ctx.page.drawRectangle({ x: MARGIN, y: barY, width: 3, height: SECTION_BAR_H, color: GOLD });

  const chipCx = MARGIN + 15;
  const chipCy = barY + SECTION_BAR_H / 2;
  ctx.page.drawCircle({ x: chipCx, y: chipCy, size: 6.5, color: GOLD });
  const label = String(index);
  ctx.page.drawText(label, {
    x: chipCx - ctx.fonts.bold.widthOfTextAtSize(label, 7) / 2,
    y: chipCy - 2.5, size: 7, font: ctx.fonts.bold, color: CHARCOAL,
  });

  ctx.page.drawText(safeLine(title.toUpperCase()), {
    x: chipCx + 12, y: barY + 6.5, size: 8.5, font: ctx.fonts.bold, color: CHARCOAL,
  });
  if (extras.subtitle) {
    const titleW = ctx.fonts.bold.widthOfTextAtSize(safeLine(title.toUpperCase()), 8.5);
    ctx.page.drawText(safeLine(extras.subtitle), {
      x: chipCx + 12 + titleW + 8, y: barY + 6.5, size: 8, font: ctx.fonts.regular, color: MUTED,
    });
  }
  ctx.y = barY - 14;
}

function renderAcknowledgement(ctx: Ctx, text: string): void {
  const lines = layoutRuns([{ text, color: rgb(0.3, 0.3, 0.3) }], ctx.fonts, 7.5, CONTENT_W - 20);
  const height = lines.length * 9.5 + 14;
  ensureSpace(ctx, height);
  ctx.page.drawRectangle({
    x: MARGIN, y: ctx.y - height + 6, width: CONTENT_W, height,
    color: CREAM, borderColor: WARM_BORDER, borderWidth: 0.6,
  });
  ctx.page.drawRectangle({
    x: MARGIN, y: ctx.y - height + 6, width: 2, height, color: GOLD_DEEP,
  });
  drawLines(ctx.page, lines, MARGIN + 10, ctx.y - 6, 7.5, 9.5);
  ctx.y -= height + 8;
}

/** A stage with a signature slot that the caller has marked unsigned; `details` is never pending. */
function isPendingSection(ctx: Ctx, section: VoucherSection): boolean {
  return section.key !== 'details' && ctx.pendingSections.has(section.key) && section.signatures.length > 0;
}

function renderPendingLine(ctx: Ctx): void {
  renderNoteLine(ctx, PENDING_STAGE_TEXT);
}

function renderNoteLine(ctx: Ctx, text: string): void {
  ensureSpace(ctx, 14);
  ctx.page.drawText(safeLine(text), {
    x: MARGIN + 4, y: ctx.y - 8, size: 8.5, font: ctx.fonts.regular, color: MUTED,
  });
  ctx.y -= 22;
}

async function renderSection(
  ctx: Ctx,
  section: VoucherSection,
  index: number,
  loadImage: VoucherImageLoader,
): Promise<void> {
  if (ctx.executive) {
    await renderExecutiveStage(ctx, section, loadImage);
    return;
  }
  renderSectionBar(ctx, section.title, index, { group: section.group, subtitle: section.subtitle });
  const closedOn = section.key === 'close' ? closedOnOf(ctx.form.formData) : null;
  if (closedOn !== null) {
    renderNoteLine(ctx, `${CLOSED_ON_TEXT} ${closedOn}`);
    return;
  }
  if (isPendingSection(ctx, section)) {
    renderPendingLine(ctx);
    return;
  }

  let pending: VoucherField | null = null;
  for (const field of section.fields) {
    if (isFullWidth(field, ctx.fonts)) {
      if (pending) {
        renderFieldRow(ctx, [pending], section.key, false);
        pending = null;
      }
      renderFieldRow(ctx, [field], section.key, true);
      continue;
    }
    if (!pending) {
      pending = field;
      continue;
    }
    renderFieldRow(ctx, [pending, field], section.key, false);
    pending = null;
  }
  if (pending) renderFieldRow(ctx, [pending], section.key, false);

  const condition = ctx.conditionModels.get(section.key);
  if (condition) {
    renderConditionBlock(ctx, condition, {
      ensureSpace: (needed) => ensureSpace(ctx, needed),
      images: ctx.conditionImages,
    });
  }

  if (section.acknowledgement) renderAcknowledgement(ctx, section.acknowledgement);
  await renderSignatures(ctx, section, loadImage);
  ctx.y -= 6;
}

/**
 * Executive look: what the summary strip prints (a rental's or an exchange's
 * Details) is not printed again; everything else goes through
 * pdfExecutiveStage.ts, which calls back here for the pending / closed-on line
 * and the unchanged condition block.
 */
async function renderExecutiveStage(ctx: Ctx, section: VoucherSection, loadImage: VoucherImageLoader): Promise<void> {
  const closedOn = section.key === 'close' ? closedOnOf(ctx.form.formData) : null;
  const bySlot = new Map(ctx.form.signatures.map((s) => [s.slotKey, s]));
  const condition = ctx.conditionModels.get(section.key);
  await renderExecutiveSection(ctx, section, ctx.readings.get(section.key) ?? null, {
    ensureSpace: (needed) => ensureSpace(ctx, needed),
    signatureImage: async (slotKey) => {
      const signature = bySlot.get(slotKey);
      const bytes = signature ? await loadImage(signature.url).catch(() => null) : null;
      return bytes ? embedImage(ctx.doc, bytes, `signature ${slotKey}`) : null;
    },
    renderCondition: () => {
      if (condition) renderConditionBlock(ctx, condition, { ensureSpace: (needed) => ensureSpace(ctx, needed), images: ctx.conditionImages });
    },
    pending: isPendingSection(ctx, section),
    renderPending: () => renderPendingLine(ctx),
    consumed: ctx.summary?.consumed ?? new Set<string>(),
    replacedBy: closedOn === null ? null : `${CLOSED_ON_TEXT} ${closedOn}`,
    renderNote: (text) => renderNoteLine(ctx, text),
  });
}

/* ── Job photos ────────────────────────────────────────────────────────── */

/** Photos past this are summarised as "+N more" — a voucher is not an album. */
const MAX_JOB_PHOTOS = 18;
const PHOTO_COLS = 3;
const PHOTO_GAP = 10;
const PHOTO_CELL_W = (CONTENT_W - PHOTO_GAP * (PHOTO_COLS - 1)) / PHOTO_COLS;
const PHOTO_CELL_H = 120;
const PHOTO_CAPTION_H = 11;
/** Room the Executive Job Photos heading takes, with the gap under it. */
const EXEC_PHOTO_HEADING_H = 33;

/** A photo printed with its own caption instead of "PHOTO n" (e.g. a dashboard check). */
export interface LabelledPdfPhoto {
  url: string;
  caption: string;
}

interface JobPhoto {
  image: PDFImage;
  /** Printed under the picture. */
  caption: string;
}

/** The job's own photos are captioned by their position in its photo list. */
function photoQueue(labelled: readonly LabelledPdfPhoto[], jobUrls: readonly string[]): LabelledPdfPhoto[] {
  const own = new Set(labelled.map((photo) => photo.url));
  const job = jobUrls
    .filter((url) => !isVideoUrl(url) && !own.has(url))
    .map((url, index) => ({ url, caption: `PHOTO ${index + 1}` }));
  return [...labelled.filter((photo) => !isVideoUrl(photo.url)), ...job].slice(0, MAX_JOB_PHOTOS);
}

/**
 * Embed the job's photos, from bytes loaded (in parallel with the rest of the
 * I/O) by loadPdfPhotos — each re-encoded to a ≤1280px JPEG as the condition
 * photos are, so a WebP or other sharp-readable upload prints instead of being
 * dropped, and a full-size photo doesn't bloat the PDF. Embedded one after
 * another once every load has settled, so the PDF's bytes don't depend on
 * which load finished first. Unloadable or undecodable URLs simply drop out.
 */
async function embedJobPhotos(
  doc: PDFDocument,
  photos: readonly LabelledPdfPhoto[],
  loaded: readonly (readonly [string, Buffer | null])[],
): Promise<JobPhoto[]> {
  const settled: (JobPhoto | null)[] = [];
  for (const [i, { caption }] of photos.entries()) {
    const bytes = loaded[i]?.[1] ?? null;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- sequential on purpose: embed order fixes the PDF's object numbering (byte-stable output); the bytes are already loaded
    const image = bytes ? await embedImage(doc, bytes, caption.toLowerCase()) : null;
    settled.push(image === null ? null : { image, caption });
  }
  return settled.filter((photo): photo is JobPhoto => photo !== null);
}

/**
 * Contact sheet of the linked job's photos, three to a row. `totalUrls` is the
 * job's full count so the note can own up to what isn't shown (both the cap and
 * anything that failed to load).
 */
function renderJobPhotos(
  ctx: Ctx,
  photos: JobPhoto[],
  totalUrls: number,
  index: number,
): void {
  if (photos.length === 0) return;
  // Executive look: the heading and its first row move together, never a heading alone at a page foot.
  // The house style keeps its layout byte for byte.
  if (ctx.executive) ensureSpace(ctx, EXEC_PHOTO_HEADING_H + PHOTO_CELL_H + PHOTO_CAPTION_H);
  renderSectionBar(ctx, 'Job Photos', index);

  for (let row = 0; row < photos.length; row += PHOTO_COLS) {
    const cells = photos.slice(row, row + PHOTO_COLS);
    ensureSpace(ctx, PHOTO_CELL_H + PHOTO_CAPTION_H);
    const top = ctx.y;

    cells.forEach((photo, column) => {
      const x = MARGIN + column * (PHOTO_CELL_W + PHOTO_GAP);
      ctx.page.drawRectangle({
        x, y: top - PHOTO_CELL_H, width: PHOTO_CELL_W, height: PHOTO_CELL_H,
        color: WHITE, borderColor: WARM_BORDER, borderWidth: 0.7,
      });
      drawContained(
        ctx.page, photo.image,
        x + 4, top - PHOTO_CELL_H + 4,
        PHOTO_CELL_W - 8, PHOTO_CELL_H - 8,
      );
      ctx.page.drawText(photo.caption, {
        x, y: top - PHOTO_CELL_H - 8.5, size: 6, font: ctx.fonts.bold, color: FAINT,
      });
    });

    ctx.y -= PHOTO_CELL_H + PHOTO_CAPTION_H + PHOTO_GAP;
  }

  const hidden = totalUrls - photos.length;
  if (hidden > 0) {
    ensureSpace(ctx, 14);
    ctx.page.drawText(
      `+${hidden} more photo${hidden === 1 ? '' : 's'} on the job record`,
      { x: MARGIN, y: ctx.y - 7, size: 7, font: ctx.fonts.regular, color: MUTED },
    );
    ctx.y -= 16;
  }
}

/* ── Vehicle condition ─────────────────────────────────────────────────── */

export interface VoucherPdfConditions {
  /** The voucher's conditions (one per section key) with marks + photos. */
  conditions?: readonly ConditionDetailDto[];
  /** Baselines from OTHER vouchers (same-voucher baselines resolve from `conditions`). */
  baselines?: readonly ConditionDto[];
  /** The job's address / workshop, printed as each condition's Location (jobLocation.ts); GPS when absent. */
  jobLocation?: string | null;
}

function conditionModelsFor(opts: VoucherPdfConditions): Map<string, ConditionBlockModel> {
  const conditions = opts.conditions ?? [];
  const byId = new Map<string, ConditionDto>([...(opts.baselines ?? []), ...conditions].map((c) => [c.id, c]));
  return new Map(conditions.map((c) => [
    c.sectionKey,
    buildConditionModel(c, c.baselineConditionId ? (byId.get(c.baselineConditionId) ?? null) : null, opts.jobLocation ?? null),
  ]));
}

/**
 * Embed every condition photo the models will print, before layout. Loads are
 * bounded and each photo downscaled to ≤1280px (pdfPhotoScale.ts) so a voucher
 * with many photos cannot exhaust memory.
 */
async function embedConditionPhotos(
  doc: PDFDocument,
  models: ReadonlyMap<string, ConditionBlockModel>,
  loadImage: VoucherImageLoader,
): Promise<Map<string, PDFImage>> {
  const urls = [...new Set([...models.values()].flatMap((m) => m.photos.map((p) => p.url)))];
  const loaded = await loadPdfPhotos(urls, loadImage);
  const settled = await Promise.all(loaded.map(async ([url, bytes]) => {
    const image = bytes ? await embedImage(doc, bytes, 'condition photo') : null;
    return image ? ([url, image] as const) : null;
  }));
  return new Map(settled.filter((e): e is readonly [string, PDFImage] => e !== null));
}

/* ── Footnotes ─────────────────────────────────────────────────────────── */

function renderFootnotes(ctx: Ctx, footnotes: string[]): void {
  if (footnotes.length === 0) return;
  const runsPerNote = footnotes.map((note) =>
    layoutRuns([{ text: `- ${note}`, color: MUTED }], ctx.fonts, 6.5, CONTENT_W - 10),
  );
  const height = runsPerNote.reduce((sum, lines) => sum + lines.length * 8, 0) + 18;
  ensureSpace(ctx, height);

  // Short gold tick, then a warm hairline across — the app's divider treatment.
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y, width: 28, height: 1.6, color: GOLD });
  ctx.page.drawLine({
    start: { x: MARGIN + 28, y: ctx.y + 0.8 },
    end: { x: PAGE_W - MARGIN, y: ctx.y + 0.8 },
    thickness: 0.5,
    color: WARM_BORDER,
  });
  ctx.y -= 12;
  for (const lines of runsPerNote) {
    const used = drawLines(ctx.page, lines, MARGIN, ctx.y, 6.5, 8);
    ctx.y -= used;
  }
}

/* ── Default signature loader ──────────────────────────────────────────── */

const PUBLIC_UPLOADS = path.join(runtimeRoot(), 'public');
const STORAGE_ROOT = fileStorageRoot();

/**
 * Resolve an app-relative `/uploads/…` path to bytes on disk. Only handles the
 * statically served shape written by /api/mobile/photos; `/api/uploads/<id>`
 * needs a DB lookup, so the generate route passes its own loader for that.
 * Returns null (never throws) for anything unresolvable.
 */
export async function defaultVoucherImageLoader(url: string): Promise<Buffer | null> {
  if (!url.startsWith('/uploads/') || url.includes('..')) return null;
  const relative = url.replace(/^\/+/, '');

  for (const root of [PUBLIC_UPLOADS, STORAGE_ROOT]) {
    const resolved = path.resolve(root, relative);
    if (!resolved.startsWith(`${path.resolve(root)}${path.sep}`)) continue;
    try {
      return await fs.readFile(resolved);
    } catch {
      // Try the next root.
    }
  }
  return null;
}

/* ── Brand mark ────────────────────────────────────────────────────────── */

/** Printed under the bar of a stage that has not been signed yet. */
export const PENDING_STAGE_TEXT = 'Pending — not yet completed';
export const CLOSED_ON_TEXT = 'Closed on';
/** Stamped across every page of a preview shown before the customer signs. */
export const DRAFT_WATERMARK = 'DRAFT — NOT SIGNED';

export interface RenderVoucherOptions {
  /** Stage keys to print as "Pending" (ignored for `details` and for stages without a signature slot). */
  pendingSections?: ReadonlySet<string>;
  /** Diagonal text drawn on every page. */
  watermark?: string;
  /** Captioned photos printed first in the photo block (the replacement's dashboard check). */
  labelledPhotos?: readonly LabelledPdfPhoto[];
}

/* ── Entry point ───────────────────────────────────────────────────────── */

/**
 * Render `form` as an A4 PDF laid out by `template`.
 *
 * `loadImage` supplies image bytes for a `VoucherSignature.url` or a
 * `jobPhotoUrls` entry; it returns null for anything it can't resolve, and the
 * slot then renders unsigned / the photo is dropped.
 *
 * `jobPhotoUrls` are the linked detailing job's photos (`photo_urls`), printed
 * as a contact sheet after the template's own sections. Callers pass them in —
 * the renderer never touches the database.
 *
 * `conditionOpts.conditions` adds a "Vehicle condition" block after the fields
 * of each section that has one (before its acknowledgement and signatures).
 * Without conditions the output is byte-identical to the pre-condition
 * renderer (pdf.golden.test.ts).
 */
export async function renderVoucherPdf(
  form: VehicleVoucherForm,
  template: VoucherTemplate,
  loadImage: VoucherImageLoader = defaultVoucherImageLoader,
  jobPhotoUrls: string[] = [],
  conditionOpts: VoucherPdfConditions = {},
  options: RenderVoucherOptions = {},
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };

  doc.setTitle(`${form.voucherNo} ${template.title}`);
  doc.setProducer('FleetOps');
  doc.setCreator('FleetOps');

  // Every byte of I/O settles here, in parallel: the layout pass below must stay
  // sequential (shared cursor/page state), so its awaits have to resolve from
  // these caches rather than serialising disk/network reads.
  const signatureUrls = [...new Set(form.signatures.map((s) => s.url))];
  const conditionModels = conditionModelsFor(conditionOpts);
  const labelledPhotos = options.labelledPhotos ?? [];
  const jobQueue = photoQueue(labelledPhotos, jobPhotoUrls);
  const [logo, signatureBytes, jobPhotoBytes, conditionImages] = await Promise.all([
    embedBrandMark(doc, 'voucher-pdf'),
    Promise.all(
      signatureUrls.map(
        async (url) => [url, await loadImage(url).catch(() => null)] as const,
      ),
    ),
    loadPdfPhotos(
      jobQueue.map((photo) => photo.url),
      loadImage,
    ),
    embedConditionPhotos(doc, conditionModels, loadImage),
  ]);
  const photos = await embedJobPhotos(doc, jobQueue, jobPhotoBytes);
  const prefetched = new Map(signatureBytes);
  const cachedLoader: VoucherImageLoader = async (url) =>
    prefetched.has(url) ? (prefetched.get(url) ?? null) : loadImage(url);

  const first = doc.addPage([PAGE_W, PAGE_H]);
  // Old stored answers (two remarks boxes, cashcard Y/N, sensor Yes/No) print in the current shape.
  const printed: VehicleVoucherForm = { ...form, formData: normalizeVoucherFormData(form.formData) };
  const ctx: Ctx = {
    doc, page: first, pages: [first], y: 0, fonts, template, form: printed, logo, conditionModels, conditionImages,
    pendingSections: options.pendingSections ?? new Set<string>(),
    executive: isExecutiveLook(template),
    summary: isExecutiveLook(template) ? executiveSummaryOf(template, printed, fonts) : null,
    readings: stageReadingsOf(conditionOpts.conditions ?? []),
  };
  drawHeader(ctx, false);

  for (const [index, section] of template.sections.entries()) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- sections mutate shared layout state (cursor y, page breaks); rendering order is inherently sequential and all image I/O is prefetched above
    await renderSection(ctx, section, index + 1, cachedLoader);
  }

  // Photos are the block after the template's own — numbered as such.
  const photoUrls = new Set([...labelledPhotos.map((photo) => photo.url), ...jobPhotoUrls]);
  renderJobPhotos(ctx, photos, photoUrls.size, template.sections.length + 1);
  renderFootnotes(ctx, template.footnotes);
  if (ctx.executive) renderExecutiveFooters(ctx.pages, fonts, printed);
  else renderPageNumbers(ctx.pages, fonts);
  const { watermark } = options;
  if (watermark) for (const page of ctx.pages) drawWatermark(page, fonts.bold, watermark);

  return Buffer.from(await doc.save());
}
