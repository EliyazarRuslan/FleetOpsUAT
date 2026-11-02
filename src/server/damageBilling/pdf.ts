// Settlement Statement PDF in the Goldbell house style (spec 2026-10-26 §8):
// charcoal masthead + gold rule, cream identity band, details, readings
// (out / in / difference), charges grouped by repair type (one amount per
// line, panels and mark / photo refs underneath — never a per-panel price),
// subtotal / GST / total, the CCE's typed signature, the acceptance note and
// contact line, then the photo evidence. Every string goes through safeLine
// (control characters and emoji once crashed a render); a photo that cannot
// be embedded is skipped. Images are embedded in parallel.
import { PDFDocument, type PDFImage, type PDFPage } from 'pdf-lib';
import {
  ADDRESS_LINES, CHARCOAL, CONTENT_W, CREAM, GOLD, GOLD_DEEP, GOLD_RULE_H, INK, MARGIN, MUTED, ON_DARK_MUTED,
  PAGE_H, PAGE_W, SUCCESS, WARM_BORDER, WHITE,
  drawBrandMarkOn, embedBrandMark, embedHouseFonts, plateY, renderPageNumbers, rightAlignedX, safeLine,
  type Fonts,
} from '@/server/pdf/houseStyle';
import { wrapText } from '@/server/vendorPortal/pdf';
import type { SettlementLayout } from './pdfLayout';

const HEADER_H = 92;
const CONT_H = 42;
const BOTTOM = 64;
const SIZE = 8.5;
const LINE = 11;
const PAD = 4;

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  fonts: Fonts;
  logo: PDFImage | null;
  layout: SettlementLayout;
}

function drawMasthead(ctx: Ctx): void {
  const { page, fonts, layout } = ctx;
  const plateRight = drawBrandMarkOn(page, ctx.logo, plateY(HEADER_H, 56), 48, 56);
  const textX = plateRight === MARGIN ? MARGIN : plateRight + 12;
  page.drawText('GOLDBELL CAR RENTAL', { x: textX, y: PAGE_H - 33, size: 14, font: fonts.bold, color: WHITE });
  ADDRESS_LINES.forEach((line, i) => {
    page.drawText(safeLine(line), { x: textX, y: PAGE_H - 48 - i * 10, size: 6.5, font: fonts.regular, color: ON_DARK_MUTED });
  });
  const title = safeLine(layout.title);
  page.drawText(title, { x: rightAlignedX(title, fonts.bold, 9.5), y: PAGE_H - 30, size: 9.5, font: fonts.bold, color: GOLD });
  const ref = safeLine(layout.ref);
  page.drawText(ref, { x: rightAlignedX(ref, fonts.bold, 15), y: PAGE_H - 49, size: 15, font: fonts.bold, color: WHITE });
  const sub = safeLine(layout.subline);
  page.drawText(sub, { x: rightAlignedX(sub, fonts.regular, 7), y: PAGE_H - 61, size: 7, font: fonts.regular, color: ON_DARK_MUTED });
}

function newPage(ctx: Ctx, first = false): void {
  ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.pages.push(ctx.page);
  const height = first ? HEADER_H : CONT_H;
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height, color: CHARCOAL });
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height: GOLD_RULE_H, color: GOLD });
  if (!first) {
    const tag = safeLine(`${ctx.layout.ref} (continued)`);
    ctx.page.drawText(safeLine(ctx.layout.title), { x: MARGIN, y: PAGE_H - 24, size: 8.5, font: ctx.fonts.bold, color: WHITE });
    ctx.page.drawText(tag, { x: rightAlignedX(tag, ctx.fonts.bold, 8), y: PAGE_H - 24, size: 8, font: ctx.fonts.bold, color: GOLD });
    ctx.y = PAGE_H - height - 16;
    return;
  }
  drawMasthead(ctx);
  const bottom = PAGE_H - height - 22;
  ctx.page.drawRectangle({ x: 0, y: bottom, width: PAGE_W, height: 22, color: CREAM });
  const identity = wrapText(ctx.layout.identity.join('   ·   '), (t) => ctx.fonts.bold.widthOfTextAtSize(t, 8), CONTENT_W)[0];
  ctx.page.drawText(identity, { x: MARGIN, y: bottom + 7.5, size: 8, font: ctx.fonts.bold, color: CHARCOAL });
  ctx.y = bottom - 16;
}

function ensure(ctx: Ctx, height: number): void {
  if (ctx.y - height < BOTTOM) newPage(ctx);
}

function heading(ctx: Ctx, title: string): void {
  ensure(ctx, 40);
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 16, width: CONTENT_W, height: 16, color: CREAM });
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 16, width: 2, height: 16, color: GOLD_DEEP });
  ctx.page.drawText(safeLine(title.toUpperCase()), { x: MARGIN + 8, y: ctx.y - 11.5, size: 7.5, font: ctx.fonts.bold, color: CHARCOAL });
  ctx.y -= 16;
}

const rule = (ctx: Ctx): void => {
  ctx.page.drawLine({ start: { x: MARGIN, y: ctx.y }, end: { x: PAGE_W - MARGIN, y: ctx.y }, thickness: 0.5, color: WARM_BORDER });
};

/** Columns of text (x offsets within the content box), wrapped, one row. */
function drawCells(ctx: Ctx, cells: readonly string[], xs: readonly number[], widths: readonly number[], bold: readonly boolean[]): void {
  const wrapped = cells.map((c, i) => wrapText(c, (t) => (bold[i] ? ctx.fonts.bold : ctx.fonts.regular).widthOfTextAtSize(t, SIZE), widths[i] - PAD * 2));
  const height = Math.max(...wrapped.map((w) => w.length)) * LINE + PAD * 2;
  ensure(ctx, height);
  wrapped.forEach((lines, i) => lines.forEach((t, j) => ctx.page.drawText(t, {
    x: MARGIN + xs[i] + PAD, y: ctx.y - PAD - 8 - j * LINE, size: SIZE, font: bold[i] ? ctx.fonts.bold : ctx.fonts.regular, color: bold[i] ? INK : MUTED,
  })));
  ctx.y -= height;
  rule(ctx);
}

function drawDetails(ctx: Ctx): void {
  heading(ctx, 'Rental');
  const labelW = CONTENT_W * 0.3;
  for (const [label, value] of ctx.layout.details) drawCells(ctx, [label, value], [0, labelW], [labelW, CONTENT_W - labelW], [false, true]);
  ctx.y -= 10;
  heading(ctx, 'Readings');
  const w = CONTENT_W / 4;
  drawCells(ctx, ['', 'Check-out', 'Check-in', 'Difference'], [0, w, w * 2, w * 3], [w, w, w, w], [false, false, false, false]);
  for (const row of ctx.layout.readings) drawCells(ctx, row, [0, w, w * 2, w * 3], [w, w, w, w], [false, true, true, true]);
  ctx.y -= 10;
}

function drawAmountRow(ctx: Ctx, label: string, amount: string, notes: readonly string[], strong = false): void {
  const amountW = 110;
  const textW = CONTENT_W - amountW - PAD * 2;
  const font = strong ? ctx.fonts.bold : ctx.fonts.regular;
  const labels = wrapText(label, (t) => ctx.fonts.bold.widthOfTextAtSize(t, SIZE), textW);
  const noteLines = notes.flatMap((n) => wrapText(n, (t) => ctx.fonts.regular.widthOfTextAtSize(t, SIZE - 1), textW));
  const height = labels.length * LINE + noteLines.length * (LINE - 1) + PAD * 2;
  ensure(ctx, height);
  labels.forEach((t, i) => ctx.page.drawText(t, { x: MARGIN + PAD, y: ctx.y - PAD - 8 - i * LINE, size: SIZE, font: ctx.fonts.bold, color: INK }));
  noteLines.forEach((t, i) => ctx.page.drawText(t, {
    x: MARGIN + PAD + 6, y: ctx.y - PAD - 8 - labels.length * LINE - i * (LINE - 1), size: SIZE - 1, font: ctx.fonts.regular, color: MUTED,
  }));
  const text = safeLine(amount);
  ctx.page.drawText(text, { x: PAGE_W - MARGIN - PAD - font.widthOfTextAtSize(text, SIZE + (strong ? 1 : 0)), y: ctx.y - PAD - 8, size: SIZE + (strong ? 1 : 0), font, color: INK });
  ctx.y -= height;
  rule(ctx);
}

function drawCharges(ctx: Ctx): void {
  for (const group of ctx.layout.groups) {
    heading(ctx, group.title);
    for (const item of group.items) drawAmountRow(ctx, item.label, item.amount, item.notes);
    ctx.y -= 8;
  }
  ensure(ctx, 60);
  ctx.layout.totals.forEach(([label, value], i) => drawAmountRow(ctx, label, value, [], i === ctx.layout.totals.length - 1));
  ctx.y -= 14;
}

function paragraph(ctx: Ctx, text: string, size: number, color = INK): void {
  for (const line of wrapText(text, (t) => ctx.fonts.regular.widthOfTextAtSize(t, size), CONTENT_W)) {
    ensure(ctx, size + 4);
    ctx.page.drawText(line, { x: MARGIN, y: ctx.y - size, size, font: ctx.fonts.regular, color });
    ctx.y -= size + 3;
  }
}

function drawSignature(ctx: Ctx): void {
  ensure(ctx, 130);
  heading(ctx, 'Assessed and issued by');
  ctx.y -= 10;
  const { name, signedAt } = ctx.layout.signature;
  ctx.page.drawText(safeLine(`Signed by ${name}`), { x: MARGIN, y: ctx.y - 14, size: 12, font: ctx.fonts.bold, color: INK });
  ctx.page.drawLine({ start: { x: MARGIN, y: ctx.y - 22 }, end: { x: MARGIN + 240, y: ctx.y - 22 }, thickness: 0.6, color: CHARCOAL });
  ctx.page.drawText(safeLine(`Customer Care Executive · ${signedAt}`), { x: MARGIN, y: ctx.y - 32, size: 7, font: ctx.fonts.regular, color: MUTED });
  ctx.page.drawText('SIGNED ELECTRONICALLY IN FLEETOPS', { x: MARGIN, y: ctx.y - 42, size: 6.5, font: ctx.fonts.bold, color: SUCCESS });
  ctx.y -= 56;
  for (const p of ctx.layout.acceptance) {
    paragraph(ctx, p, 7.5, MUTED);
    ctx.y -= 2;
  }
}

async function embed(doc: PDFDocument, bytes: Buffer | null): Promise<PDFImage | null> {
  if (!bytes) return null;
  try {
    return bytes[0] === 0x89 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch (error) {
    console.error('[damage-settlement-pdf] photo could not be embedded:', error);
    return null;
  }
}

async function drawPhotos(ctx: Ctx, photos: ReadonlyArray<Buffer | null>): Promise<void> {
  const embedded = await Promise.all(ctx.layout.photos.map((_, i) => embed(ctx.doc, photos[i] ?? null)));
  const cells = ctx.layout.photos.map((p, i) => ({ caption: p.caption, img: embedded[i] })).filter((c): c is { caption: string; img: PDFImage } => c.img !== null);
  if (cells.length === 0) return;
  newPage(ctx);
  heading(ctx, `Photo evidence (${cells.length})`);
  ctx.y -= 8;
  const cellW = (CONTENT_W - 10) / 2;
  const cellH = 160;
  for (let i = 0; i < cells.length; i += 2) {
    ensure(ctx, cellH + 24);
    for (const [j, cell] of cells.slice(i, i + 2).entries()) {
      const x = MARGIN + j * (cellW + 10);
      const scale = Math.min(cellW / cell.img.width, cellH / cell.img.height, 1);
      const w = cell.img.width * scale;
      const h = cell.img.height * scale;
      ctx.page.drawImage(cell.img, { x: x + (cellW - w) / 2, y: ctx.y - h, width: w, height: h });
      const caption = wrapText(cell.caption, (t) => ctx.fonts.regular.widthOfTextAtSize(t, 7), cellW)[0];
      ctx.page.drawText(caption, { x, y: ctx.y - cellH - 10, size: 7, font: ctx.fonts.regular, color: MUTED });
    }
    ctx.y -= cellH + 24;
  }
}

/** Render the statement; `photos` are aligned with layout.photos (null / bad bytes are skipped). */
export async function renderSettlementPdf(layout: SettlementLayout, photos: ReadonlyArray<Buffer | null>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(safeLine(`${layout.ref} Damage Settlement Statement`));
  doc.setProducer('FleetOps');
  doc.setCreator('FleetOps');
  const [fonts, logo] = await Promise.all([embedHouseFonts(doc), embedBrandMark(doc, 'damage-settlement-pdf')]);
  const ctx = { doc, pages: [], y: 0, fonts, logo, layout } as unknown as Ctx;
  newPage(ctx, true);
  drawDetails(ctx);
  drawCharges(ctx);
  drawSignature(ctx);
  await drawPhotos(ctx, photos);
  renderPageNumbers(ctx.pages, fonts, layout.ref);
  return doc.save();
}
