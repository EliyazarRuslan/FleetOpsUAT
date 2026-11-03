// Renders a ConditionBlockModel (conditionModel.ts) into the voucher PDF:
// diagrams with numbered pins + legend, mark table, readings/comparison and
// the mark photo sheet. Sequential on the shared cursor; every image is
// already embedded (see renderVoucherPdf's prefetch), so nothing here awaits.
// All text goes through safeLine (WinAnsi / control-char safety).
import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import {
  CHARCOAL, CONTENT_W, CREAM, FAINT, GOLD, INK, MARGIN, MUTED, WARM_BORDER, WHITE, safeLine, type Fonts,
} from '@/server/pdf/houseStyle';
import { PIN_LEGEND, type ConditionBlockModel, type ModelPhoto, type ModelRow, type ModelView, type PinStyle } from './conditionModel';

/** The renderer's shared cursor state (structurally pdf.ts's Ctx). */
export interface BlockCtx {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  fonts: Fonts;
}

export interface BlockDeps {
  /** pdf.ts's ensureSpace bound to the context (may add a continuation page). */
  ensureSpace: (needed: number) => void;
  /** Pre-embedded photo images by url; a missing url just drops from the sheet. */
  images: ReadonlyMap<string, PDFImage>;
}

const DANGER = rgb(0.863, 0.149, 0.149);
const AMBER = rgb(0.961, 0.62, 0.043);
const OUTLINE_FILL = rgb(0.985, 0.976, 0.965);
const DETAIL = rgb(0.55, 0.55, 0.56);

const PIN_STYLE: Record<PinStyle, { fill: RGB; border: RGB; text: RGB }> = {
  NEW_MAJOR: { fill: DANGER, border: DANGER, text: WHITE },
  NEW_MINOR: { fill: AMBER, border: AMBER, text: CHARCOAL },
  PRE_EXISTING: { fill: FAINT, border: FAINT, text: WHITE },
  RESOLVED: { fill: WHITE, border: FAINT, text: MUTED },
};

const GRID_GAP = 10;
const CELL_W = (CONTENT_W - GRID_GAP) / 2;
const CELL_H = 134;
const CELL_LABEL_H = 16;
const CELL_PAD = 8;
const PIN_R = 5.5;
const TITLE_H = 30;

/* ── Text helpers ──────────────────────────────────────────────────────── */

/** Greedy wrap of one safe line; an over-long word is split by characters. */
export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safeLine(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= maxWidth;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (!fits(rest) && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && !fits(rest.slice(0, n))) n -= 1;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [''];
}

/** One line cut to `maxWidth` with "..." when it does not fit. */
function clip(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const safe = safeLine(text);
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let n = safe.length;
  while (n > 0 && font.widthOfTextAtSize(`${safe.slice(0, n)}...`, size) > maxWidth) n -= 1;
  return `${safe.slice(0, n).trimEnd()}...`;
}

/* ── Title ─────────────────────────────────────────────────────────────── */

function renderTitle(ctx: BlockCtx, model: ConditionBlockModel, deps: BlockDeps): void {
  // Keep the title with the first row of diagrams.
  deps.ensureSpace(TITLE_H + CELL_H);
  const { page, fonts } = ctx;
  const y = ctx.y - 10;
  page.drawRectangle({ x: MARGIN, y: y - 2, width: 3, height: 13, color: GOLD });
  page.drawText(safeLine(model.title.toUpperCase()), { x: MARGIN + 9, y, size: 9, font: fonts.bold, color: CHARCOAL });
  const line = safeLine(model.vehicleLine);
  const w = fonts.regular.widthOfTextAtSize(line, 7.5);
  page.drawText(line, { x: MARGIN + CONTENT_W - w, y: y + 1, size: 7.5, font: fonts.regular, color: MUTED });
  page.drawLine({
    start: { x: MARGIN, y: y - 7 }, end: { x: MARGIN + CONTENT_W, y: y - 7 }, thickness: 0.6, color: WARM_BORDER,
  });
  ctx.y -= TITLE_H - 4;
}

/* ── Diagrams ──────────────────────────────────────────────────────────── */

function drawPin(page: PDFPage, fonts: Fonts, x: number, y: number, style: PinStyle, label: string): void {
  const s = PIN_STYLE[style];
  page.drawCircle({ x, y, size: PIN_R, color: s.fill, borderColor: s.border, borderWidth: 0.9 });
  const size = label.length > 2 ? 4.8 : 6;
  page.drawText(label, {
    x: x - fonts.bold.widthOfTextAtSize(label, size) / 2, y: y - size * 0.36, size, font: fonts.bold, color: s.text,
  });
}

function drawView(ctx: BlockCtx, v: ModelView, x: number, top: number): void {
  const { page, fonts } = ctx;
  page.drawRectangle({ x, y: top - CELL_H, width: CELL_W, height: CELL_H, color: WHITE, borderColor: WARM_BORDER, borderWidth: 0.7 });
  page.drawText(safeLine(v.label.toUpperCase()), { x: x + CELL_PAD, y: top - 11, size: 6.5, font: fonts.bold, color: MUTED });

  const areaW = CELL_W - CELL_PAD * 2;
  const areaH = CELL_H - CELL_LABEL_H - CELL_PAD;
  const { w, h } = v.def.viewBox;
  const scale = Math.min(areaW / w, areaH / h);
  const ox = x + CELL_PAD + (areaW - w * scale) / 2;
  const oy = top - CELL_LABEL_H - (areaH - h * scale) / 2;
  v.def.paths.forEach((d, i) => {
    if (i === 0) {
      page.drawSvgPath(d, { x: ox, y: oy, scale, color: OUTLINE_FILL, borderColor: CHARCOAL, borderWidth: 1.1 / scale });
    } else {
      page.drawSvgPath(d, { x: ox, y: oy, scale, borderColor: DETAIL, borderWidth: 0.6 / scale });
    }
  });
  for (const pin of v.pins) {
    drawPin(page, fonts, ox + pin.x * w * scale, oy - pin.y * h * scale, pin.style, String(pin.number));
  }
}

function renderLegend(ctx: BlockCtx, deps: BlockDeps): void {
  deps.ensureSpace(16);
  const { page, fonts } = ctx;
  let x = MARGIN + PIN_R;
  const y = ctx.y - 8;
  for (const item of PIN_LEGEND) {
    drawPin(page, fonts, x, y, item.style, '');
    const label = safeLine(item.label);
    page.drawText(label, { x: x + PIN_R + 4, y: y - 2.5, size: 7, font: fonts.regular, color: INK });
    x += PIN_R * 2 + 12 + fonts.regular.widthOfTextAtSize(label, 7);
  }
  ctx.y -= 20;
}

function renderDiagrams(ctx: BlockCtx, views: ModelView[], deps: BlockDeps): void {
  for (let i = 0; i < views.length; i += 2) {
    deps.ensureSpace(CELL_H);
    const top = ctx.y;
    views.slice(i, i + 2).forEach((v, col) => drawView(ctx, v, MARGIN + col * (CELL_W + GRID_GAP), top));
    ctx.y -= CELL_H + GRID_GAP;
  }
  renderLegend(ctx, deps);
}

/* ── Mark table ────────────────────────────────────────────────────────── */

const COLS: ReadonlyArray<{ key: keyof ModelRow; label: string; w: number }> = [
  { key: 'no', label: 'No.', w: 24 },
  { key: 'place', label: 'View / zone', w: 128 },
  { key: 'type', label: 'Type', w: 56 },
  { key: 'severity', label: 'Severity', w: 48 },
  { key: 'status', label: 'Status', w: 66 },
  { key: 'note', label: 'Note', w: CONTENT_W - 322 },
];
const CELL_TEXT = 7.5;
const ROW_LINE_H = 9;
const ROW_PAD = 4;
const HEAD_H = 15;

function drawTableHead(ctx: BlockCtx): void {
  const { page, fonts } = ctx;
  page.drawRectangle({ x: MARGIN, y: ctx.y - HEAD_H, width: CONTENT_W, height: HEAD_H, color: CREAM, borderColor: WARM_BORDER, borderWidth: 0.6 });
  let x = MARGIN;
  for (const col of COLS) {
    page.drawText(col.label.toUpperCase(), { x: x + 5, y: ctx.y - 10, size: 6, font: fonts.bold, color: MUTED });
    x += col.w;
  }
  ctx.y -= HEAD_H;
}

function rowCells(ctx: BlockCtx, row: ModelRow): string[][] {
  const { fonts } = ctx;
  return COLS.map((col) => {
    const font = col.key === 'no' ? fonts.bold : fonts.regular;
    return col.key === 'note' || col.key === 'place'
      ? wrapText(row[col.key], font, CELL_TEXT, col.w - 10)
      : [clip(row[col.key], font, CELL_TEXT, col.w - 10)];
  });
}

function renderTable(ctx: BlockCtx, rows: ModelRow[], deps: BlockDeps): void {
  if (rows.length === 0) {
    deps.ensureSpace(16);
    ctx.page.drawText('No damage marked.', { x: MARGIN, y: ctx.y - 9, size: 7.5, font: ctx.fonts.regular, color: MUTED });
    ctx.y -= 18;
    return;
  }
  deps.ensureSpace(HEAD_H + 20);
  drawTableHead(ctx);
  rows.forEach((row, index) => {
    const cells = rowCells(ctx, row);
    const height = Math.max(...cells.map((c) => c.length)) * ROW_LINE_H + ROW_PAD * 2;
    const before = ctx.page;
    deps.ensureSpace(height);
    if (ctx.page !== before) drawTableHead(ctx);
    const { page, fonts } = ctx;
    page.drawRectangle({
      x: MARGIN, y: ctx.y - height, width: CONTENT_W, height,
      color: index % 2 === 0 ? WHITE : OUTLINE_FILL, borderColor: WARM_BORDER, borderWidth: 0.4,
    });
    let x = MARGIN;
    cells.forEach((lines, c) => {
      const font = COLS[c].key === 'no' ? fonts.bold : fonts.regular;
      lines.forEach((text, l) => {
        page.drawText(text, { x: x + 5, y: ctx.y - ROW_PAD - 6.5 - l * ROW_LINE_H, size: CELL_TEXT, font, color: INK });
      });
      x += COLS[c].w;
    });
    ctx.y -= height;
  });
  ctx.y -= 10;
}

/* ── Readings ──────────────────────────────────────────────────────────── */

function renderReadings(ctx: BlockCtx, readings: string[], deps: BlockDeps): void {
  const { fonts } = ctx;
  const lines = readings.flatMap((r) => wrapText(r, fonts.regular, 7.5, CONTENT_W - 20));
  const height = lines.length * 10 + 12;
  deps.ensureSpace(height);
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - height, width: CONTENT_W, height, color: CREAM, borderColor: WARM_BORDER, borderWidth: 0.6 });
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - height, width: 2, height, color: GOLD });
  lines.forEach((text, i) => {
    ctx.page.drawText(text, { x: MARGIN + 10, y: ctx.y - 14 - i * 10, size: 7.5, font: fonts.regular, color: INK });
  });
  ctx.y -= height + 10;
}

/* ── Photos ────────────────────────────────────────────────────────────── */

const PH_COLS = 4;
const PH_GAP = 8;
const PH_W = (CONTENT_W - PH_GAP * (PH_COLS - 1)) / PH_COLS;
const PH_H = 92;
const PH_CAP = 11;
const PH_LABEL_H = 14;

function drawContained(page: PDFPage, image: PDFImage, x: number, y: number, boxW: number, boxH: number): void {
  const scale = Math.min(boxW / image.width, boxH / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, { x: x + (boxW - width) / 2, y: y + (boxH - height) / 2, width, height });
}

function renderPhotos(ctx: BlockCtx, photos: ModelPhoto[], hidden: number, deps: BlockDeps): void {
  const shown = photos.filter((p) => deps.images.has(p.url));
  const missing = photos.length - shown.length + hidden;
  if (shown.length > 0) {
    deps.ensureSpace(PH_LABEL_H + PH_H + PH_CAP); // label stays with the first row
    ctx.page.drawText('CONDITION PHOTOS', { x: MARGIN, y: ctx.y - 7, size: 6.5, font: ctx.fonts.bold, color: MUTED });
    ctx.y -= PH_LABEL_H;
  }
  for (let i = 0; i < shown.length; i += PH_COLS) {
    deps.ensureSpace(PH_H + PH_CAP);
    const top = ctx.y;
    shown.slice(i, i + PH_COLS).forEach((p, col) => {
      const x = MARGIN + col * (PH_W + PH_GAP);
      ctx.page.drawRectangle({ x, y: top - PH_H, width: PH_W, height: PH_H, color: WHITE, borderColor: WARM_BORDER, borderWidth: 0.7 });
      drawContained(ctx.page, deps.images.get(p.url)!, x + 3, top - PH_H + 3, PH_W - 6, PH_H - 6);
      ctx.page.drawText(clip(p.caption.toUpperCase(), ctx.fonts.bold, 6, PH_W), {
        x, y: top - PH_H - 8.5, size: 6, font: ctx.fonts.bold, color: FAINT,
      });
    });
    ctx.y -= PH_H + PH_CAP + PH_GAP;
  }
  if (missing > 0) {
    deps.ensureSpace(14);
    ctx.page.drawText(`+${missing} more condition photo${missing === 1 ? '' : 's'} on the vehicle check record`, {
      x: MARGIN, y: ctx.y - 7, size: 7, font: ctx.fonts.regular, color: MUTED,
    });
    ctx.y -= 16;
  }
}

/** Draw one section's condition block at the cursor. */
export function renderConditionBlock(ctx: BlockCtx, model: ConditionBlockModel, deps: BlockDeps): void {
  renderTitle(ctx, model, deps);
  renderDiagrams(ctx, model.views, deps);
  renderTable(ctx, model.rows, deps);
  renderReadings(ctx, model.readings, deps);
  renderPhotos(ctx, model.photos, model.hiddenPhotos, deps);
  ctx.y -= 4;
}
