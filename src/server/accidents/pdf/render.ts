// SAS statement PDF in the Goldbell house style (spec 2026-10-23 §2.2):
// charcoal masthead + gold rule, cream identity band, the paper form's blocks
// as label / value tables that break across pages, the story, the sketch,
// the verbatim notice + PDPA consent + declaration, the three signature slots
// and a photo appendix. Every string comes from the pure layout model or the
// verbatim notice and goes through safeLine (control characters once crashed
// a render). Images arrive pre-loaded (signatures already hash-verified).
import { PDFDocument, type PDFImage, type PDFPage } from 'pdf-lib';
import { SAS_DECLARATION, SAS_FORM_VERSION, sasNoticeParagraphs } from '@/lib/accidents/sasNotice';
import {
  ADDRESS_LINES, CHARCOAL, CONTENT_W, CREAM, GOLD, GOLD_DEEP, GOLD_RULE_H, INK, MARGIN, MUTED, ON_DARK_MUTED,
  PAGE_H, PAGE_W, WARM_BORDER, WHITE,
  drawBrandMarkOn, embedBrandMark, embedHouseFonts, plateY, renderPageNumbers, rightAlignedX, safeLine,
  type Fonts,
} from '@/server/pdf/houseStyle';
import { wrapText } from '@/server/vendorPortal/pdf';
import type { Block, SasPdfLayout } from './layout';

export interface SasPdfImages {
  sketch: Buffer | null;
  /** Keyed by the layout's signature slot index. */
  signatures: Array<Buffer | null>;
  photos: Buffer[];
}

const HEADER_H = 92;
const CONT_H = 42;
const BOTTOM = 64;
const LABEL_W = CONTENT_W * 0.4;
const SIZE = 8.5;
const LINE = 11;
const PAD = 4;
const MAX_PHOTOS = 12;

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  fonts: Fonts;
  logo: PDFImage | null;
  layout: SasPdfLayout;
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

function drawIdentity(ctx: Ctx, top: number): number {
  const bottom = top - 22;
  ctx.page.drawRectangle({ x: 0, y: bottom, width: PAGE_W, height: 22, color: CREAM });
  const text = wrapText(ctx.layout.identity.join('   ·   '), (t) => ctx.fonts.bold.widthOfTextAtSize(t, 8), CONTENT_W)[0];
  ctx.page.drawText(text, { x: MARGIN, y: bottom + 7.5, size: 8, font: ctx.fonts.bold, color: CHARCOAL });
  return bottom;
}

function newPage(ctx: Ctx, first = false): void {
  ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.pages.push(ctx.page);
  const height = first ? HEADER_H : CONT_H;
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height, color: CHARCOAL });
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height: GOLD_RULE_H, color: GOLD });
  if (first) {
    drawMasthead(ctx);
    ctx.y = drawIdentity(ctx, PAGE_H - height) - 16;
    return;
  }
  const tag = safeLine(`${ctx.layout.ref} (continued)`);
  ctx.page.drawText(safeLine(ctx.layout.title), { x: MARGIN, y: PAGE_H - 24, size: 8.5, font: ctx.fonts.bold, color: WHITE });
  ctx.page.drawText(tag, { x: rightAlignedX(tag, ctx.fonts.bold, 8), y: PAGE_H - 24, size: 8, font: ctx.fonts.bold, color: GOLD });
  ctx.y = PAGE_H - height - 16;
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

function drawRow(ctx: Ctx, label: string, value: string): void {
  const measure = (t: string) => ctx.fonts.regular.widthOfTextAtSize(t, SIZE);
  const labels = wrapText(label, measure, LABEL_W - PAD * 2);
  const values = wrapText(value, measure, CONTENT_W - LABEL_W - PAD * 2);
  const height = Math.max(labels.length, values.length) * LINE + PAD * 2;
  ensure(ctx, height);
  labels.forEach((t, i) => ctx.page.drawText(t, { x: MARGIN + PAD, y: ctx.y - PAD - 8 - i * LINE, size: SIZE, font: ctx.fonts.regular, color: MUTED }));
  values.forEach((t, i) => ctx.page.drawText(t, { x: MARGIN + LABEL_W + PAD, y: ctx.y - PAD - 8 - i * LINE, size: SIZE, font: ctx.fonts.bold, color: INK }));
  ctx.y -= height;
  ctx.page.drawLine({ start: { x: MARGIN, y: ctx.y }, end: { x: PAGE_W - MARGIN, y: ctx.y }, thickness: 0.5, color: WARM_BORDER });
}

function drawBlock(ctx: Ctx, block: Block): void {
  heading(ctx, block.title);
  for (const [label, value] of block.rows) drawRow(ctx, label, value);
  ctx.y -= 10;
}

function paragraph(ctx: Ctx, text: string, size: number, color = INK): void {
  const lines = wrapText(text, (t) => ctx.fonts.regular.widthOfTextAtSize(t, size), CONTENT_W);
  for (const line of lines) {
    ensure(ctx, size + 4);
    ctx.page.drawText(line, { x: MARGIN, y: ctx.y - size, size, font: ctx.fonts.regular, color });
    ctx.y -= size + 3;
  }
}

async function embed(doc: PDFDocument, bytes: Buffer | null): Promise<PDFImage | null> {
  if (!bytes) return null;
  try {
    return bytes[0] === 0x89 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch (error) {
    console.error('[accident-pdf] image could not be embedded:', error);
    return null;
  }
}

function drawImageFit(ctx: Ctx, img: PDFImage, x: number, maxW: number, maxH: number): number {
  const scale = Math.min(maxW / img.width, maxH / img.height, 1);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.page.drawImage(img, { x: x + (maxW - w) / 2, y: ctx.y - h, width: w, height: h });
  return h;
}

async function drawStoryAndSketch(ctx: Ctx, sketch: Buffer | null): Promise<void> {
  heading(ctx, 'Describe circumstance of the accident');
  ctx.y -= 4;
  paragraph(ctx, ctx.layout.circumstances || ' ', SIZE + 0.5);
  ctx.y -= 8;
  const img = await embed(ctx.doc, sketch);
  ensure(ctx, img ? 330 : 40);
  heading(ctx, 'Sketch plan');
  ctx.y -= 6;
  if (!img) {
    paragraph(ctx, 'No sketch attached.', SIZE, MUTED);
    return;
  }
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 300, width: CONTENT_W, height: 300, borderColor: WARM_BORDER, borderWidth: 0.6 });
  drawImageFit(ctx, img, MARGIN + 4, CONTENT_W - 8, 292);
  ctx.y -= 310;
}

function drawNotice(ctx: Ctx): void {
  heading(ctx, 'Important notice');
  ctx.y -= 4;
  for (const p of sasNoticeParagraphs()) {
    paragraph(ctx, p, 7.5);
    ctx.y -= 2;
  }
  ctx.y -= 6;
  // The declaration and the signatures that answer it stay on one page.
  ensure(ctx, 170);
  heading(ctx, 'Declaration');
  ctx.y -= 4;
  paragraph(ctx, SAS_DECLARATION, SIZE + 0.5);
  ctx.y -= 8;
}

async function drawSignatures(ctx: Ctx, images: Array<Buffer | null>): Promise<void> {
  const colW = (CONTENT_W - 16) / 3;
  ensure(ctx, 110);
  const top = ctx.y;
  const embedded = await Promise.all(ctx.layout.signatures.map((_, i) => embed(ctx.doc, images[i] ?? null)));
  for (const [i, slot] of ctx.layout.signatures.entries()) {
    const x = MARGIN + i * (colW + 8);
    const img = embedded[i];
    ctx.y = top;
    if (img) drawImageFit(ctx, img, x, colW, 54);
    else if (slot.name) ctx.page.drawText(safeLine(slot.name), { x, y: top - 34, size: 10, font: ctx.fonts.bold, color: INK });
    ctx.page.drawLine({ start: { x, y: top - 58 }, end: { x: x + colW, y: top - 58 }, thickness: 0.6, color: CHARCOAL });
    const caption = wrapText(slot.label, (t) => ctx.fonts.regular.widthOfTextAtSize(t, 6.5), colW);
    caption.forEach((t, j) => ctx.page.drawText(t, { x, y: top - 68 - j * 8, size: 6.5, font: ctx.fonts.regular, color: MUTED }));
    const when = slot.signedAt ? safeLine(`${slot.signedAt} SGT`) : '';
    if (when) ctx.page.drawText(when, { x, y: top - 70 - caption.length * 8, size: 6.5, font: ctx.fonts.bold, color: INK });
  }
  ctx.y = top - 100;
}

async function drawPhotos(ctx: Ctx, photos: Buffer[]): Promise<void> {
  const list = photos.slice(0, MAX_PHOTOS);
  if (list.length === 0) return;
  newPage(ctx);
  heading(ctx, `Damage photos (${list.length}${photos.length > MAX_PHOTOS ? ` of ${photos.length}` : ''})`);
  ctx.y -= 8;
  const cellW = (CONTENT_W - 10) / 2;
  const cellH = 170;
  const embedded = await Promise.all(list.map((bytes) => embed(ctx.doc, bytes)));
  for (let i = 0; i < embedded.length; i += 2) {
    ensure(ctx, cellH + 10);
    for (const [j, img] of embedded.slice(i, i + 2).entries()) {
      if (img) drawImageFit(ctx, img, MARGIN + j * (cellW + 10), cellW, cellH);
    }
    ctx.y -= cellH + 10;
  }
}

export async function renderSasPdf(layout: SasPdfLayout, images: SasPdfImages): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(safeLine(`${layout.ref} Singapore Accident Statement`));
  doc.setProducer('FleetOps');
  doc.setCreator('FleetOps');
  const [fonts, logo] = await Promise.all([embedHouseFonts(doc), embedBrandMark(doc, 'accident-pdf')]);
  const ctx = { doc, pages: [], y: 0, fonts, logo, layout } as unknown as Ctx;
  newPage(ctx, true);
  for (const block of layout.blocks) drawBlock(ctx, block);
  await drawStoryAndSketch(ctx, images.sketch);
  drawNotice(ctx);
  await drawSignatures(ctx, images.signatures);
  await drawPhotos(ctx, images.photos);
  renderPageNumbers(ctx.pages, fonts, `GIA SAS ${SAS_FORM_VERSION} · ${layout.integrity}`);
  return doc.save();
}
