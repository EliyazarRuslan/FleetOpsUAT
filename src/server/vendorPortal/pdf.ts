// Quotation PDFs (spec §7, plan Task 4.5) in the Goldbell house style shared
// with the voucher forms (src/server/pdf/houseStyle.ts): charcoal masthead with
// the group mark and gold rule, cream identity band, a line table that breaks
// across pages with its header repeated, a totals block, and the house footer.
// Every printed string comes from the pure layout model (pdf.layout.ts).
import { PDFDocument, type PDFImage, type PDFPage } from 'pdf-lib';
import {
  ADDRESS_LINES, CHARCOAL, CONTENT_W, CREAM, GOLD, GOLD_DEEP, GOLD_RULE_H, INK, MARGIN, MUTED, ON_DARK_MUTED,
  PAGE_H, PAGE_W, WARM_BORDER, WHITE,
  drawBrandMarkOn, embedBrandMark, embedHouseFonts, plateY, renderPageNumbers, rightAlignedX, safeLine,
  type Fonts,
} from '@/server/pdf/houseStyle';
import { buildQuotationLayout, type LayoutColumn, type QuotationLayout, type QuotationPdfVariant } from './pdf.layout';
import type { StaffQuotation } from './staffQuotation';

export { CustomerPricesIncomplete, isQuotationPdfVariant, type QuotationPdfVariant } from './pdf.layout';

const HEADER_H = 92;
const HEADER_CONT_H = 42;
const IDENTITY_H = 22;
const BOTTOM_LIMIT = 70;
const CELL_SIZE = 8.5;
const CELL_LINE_H = 11;
const CELL_PAD_Y = 5;
const CELL_PAD_X = 4;
const TABLE_HEAD_H = 18;

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  fonts: Fonts;
  logo: PDFImage | null;
  layout: QuotationLayout;
  cols: { col: LayoutColumn; x: number; width: number }[];
}

/** Greedy word wrap; an over-long word is broken by characters. */
export function wrapText(text: string, measure: (s: string) => number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  const pushWord = (word: string) => {
    let rest = word;
    while (measure(rest) > maxWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut -= 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  };
  for (const word of safeLine(text).split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    pushWord(word);
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [''];
}

function columnsOf(layout: QuotationLayout): Ctx['cols'] {
  const fixed = layout.columns.reduce((s, c) => s + (c.width ?? 0), 0);
  let x = MARGIN;
  return layout.columns.map((col) => {
    const width = col.width ?? CONTENT_W - fixed;
    const out = { col, x, width };
    x += width;
    return out;
  });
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

function drawIdentityBand(ctx: Ctx, top: number): number {
  if (ctx.layout.identity.length === 0) return top;
  const bottom = top - IDENTITY_H;
  ctx.page.drawRectangle({ x: 0, y: bottom, width: PAGE_W, height: IDENTITY_H, color: CREAM });
  ctx.page.drawLine({ start: { x: 0, y: bottom }, end: { x: PAGE_W, y: bottom }, thickness: 0.6, color: WARM_BORDER });
  const text = wrapText(ctx.layout.identity.join('   ·   '), (s) => ctx.fonts.bold.widthOfTextAtSize(s, 8), CONTENT_W)[0];
  ctx.page.drawText(text, { x: MARGIN, y: bottom + 7.5, size: 8, font: ctx.fonts.bold, color: CHARCOAL });
  return bottom;
}

function drawBand(ctx: Ctx, continuation: boolean): void {
  const height = continuation ? HEADER_CONT_H : HEADER_H;
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height, color: CHARCOAL });
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height: GOLD_RULE_H, color: GOLD });
  if (!continuation) {
    drawMasthead(ctx);
    ctx.y = drawIdentityBand(ctx, PAGE_H - height) - 18;
    return;
  }
  const plateRight = drawBrandMarkOn(ctx.page, ctx.logo, plateY(HEADER_CONT_H, 30), 26, 30);
  const textX = plateRight === MARGIN ? MARGIN : plateRight + 10;
  ctx.page.drawText(safeLine(ctx.layout.title), { x: textX, y: PAGE_H - 24, size: 8.5, font: ctx.fonts.bold, color: WHITE });
  const tag = safeLine(`${ctx.layout.ref} (continued)`);
  ctx.page.drawText(tag, { x: rightAlignedX(tag, ctx.fonts.bold, 8), y: PAGE_H - 24, size: 8, font: ctx.fonts.bold, color: GOLD });
  ctx.y = PAGE_H - height - 18;
}

function cellX(c: Ctx['cols'][number], text: string, font: Fonts['regular'], size: number): number {
  return c.col.align === 'right' ? c.x + c.width - CELL_PAD_X - font.widthOfTextAtSize(text, size) : c.x + CELL_PAD_X;
}

function drawTableHead(ctx: Ctx): void {
  const top = ctx.y;
  ctx.page.drawRectangle({ x: MARGIN, y: top - TABLE_HEAD_H, width: CONTENT_W, height: TABLE_HEAD_H, color: CREAM });
  ctx.page.drawRectangle({ x: MARGIN, y: top - TABLE_HEAD_H, width: 2, height: TABLE_HEAD_H, color: GOLD_DEEP });
  for (const c of ctx.cols) {
    const label = safeLine(c.col.label.toUpperCase());
    ctx.page.drawText(label, { x: cellX(c, label, ctx.fonts.bold, 7), y: top - 12, size: 7, font: ctx.fonts.bold, color: CHARCOAL });
  }
  ctx.y = top - TABLE_HEAD_H;
}

function newPage(ctx: Ctx, continuation: boolean): void {
  ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.pages.push(ctx.page);
  drawBand(ctx, continuation);
}

function drawRows(ctx: Ctx): void {
  const measure = (s: string) => ctx.fonts.regular.widthOfTextAtSize(s, CELL_SIZE);
  drawTableHead(ctx);
  for (const row of ctx.layout.rows) {
    const cells = ctx.cols.map((c) => ({
      c,
      lines: wrapText(row[c.col.key] ?? '', measure, c.width - CELL_PAD_X * 2),
    }));
    const height = Math.max(...cells.map((x) => x.lines.length)) * CELL_LINE_H + CELL_PAD_Y * 2;
    if (ctx.y - height < BOTTOM_LIMIT) {
      newPage(ctx, true);
      drawTableHead(ctx);
    }
    for (const { c, lines } of cells) {
      lines.forEach((line, i) => {
        ctx.page.drawText(line, {
          x: cellX(c, line, ctx.fonts.regular, CELL_SIZE), y: ctx.y - CELL_PAD_Y - 8 - i * CELL_LINE_H,
          size: CELL_SIZE, font: ctx.fonts.regular, color: INK,
        });
      });
    }
    ctx.y -= height;
    ctx.page.drawLine({ start: { x: MARGIN, y: ctx.y }, end: { x: PAGE_W - MARGIN, y: ctx.y }, thickness: 0.5, color: WARM_BORDER });
  }
}

function drawTotals(ctx: Ctx): void {
  const totals = ctx.layout.totals;
  if (!totals) return;
  const needed = totals.length * 15 + 14;
  if (ctx.y - needed < BOTTOM_LIMIT) newPage(ctx, true);
  ctx.y -= 14;
  for (const t of totals) {
    const font = t.strong ? ctx.fonts.bold : ctx.fonts.regular;
    const size = t.strong ? 10 : 8.5;
    const value = safeLine(t.value);
    ctx.page.drawText(safeLine(t.label), { x: PAGE_W - MARGIN - 190, y: ctx.y - size, size, font, color: t.strong ? CHARCOAL : MUTED });
    ctx.page.drawText(value, { x: rightAlignedX(value, font, size) - CELL_PAD_X, y: ctx.y - size, size, font, color: INK });
    ctx.y -= 15;
  }
}

function drawIssuer(ctx: Ctx): void {
  ctx.page.drawText(safeLine(ctx.layout.issuer), { x: MARGIN, y: ctx.y - 9, size: 9, font: ctx.fonts.bold, color: CHARCOAL });
  ctx.y -= 14;
  if (ctx.layout.repairBy) {
    ctx.page.drawText(safeLine(ctx.layout.repairBy), { x: MARGIN, y: ctx.y - 8.5, size: 8.5, font: ctx.fonts.regular, color: INK });
    ctx.y -= 13;
  }
  if (ctx.layout.notice) {
    ctx.page.drawText(safeLine(ctx.layout.notice), { x: MARGIN, y: ctx.y - 8, size: 7.5, font: ctx.fonts.regular, color: GOLD_DEEP });
    ctx.y -= 12;
  }
  ctx.y -= 8;
}

/** Throws CustomerPricesIncomplete for CUSTOMER while a line has no markup. */
export async function renderQuotationPdf(
  q: StaffQuotation,
  variant: QuotationPdfVariant,
): Promise<Uint8Array> {
  const layout = buildQuotationLayout(q, variant);
  const doc = await PDFDocument.create();
  doc.setTitle(safeLine(`${layout.ref} ${layout.title}`));
  doc.setProducer('FleetOps');
  doc.setCreator('FleetOps');
  const [fonts, logo] = await Promise.all([embedHouseFonts(doc), embedBrandMark(doc, 'quotation-pdf')]);
  const first = doc.addPage([PAGE_W, PAGE_H]);
  const ctx: Ctx = { doc, page: first, pages: [first], y: 0, fonts, logo, layout, cols: columnsOf(layout) };
  drawBand(ctx, false);
  drawIssuer(ctx);
  drawRows(ctx);
  drawTotals(ctx);
  renderPageNumbers(ctx.pages, fonts, layout.footerNote ?? undefined);
  return doc.save();
}
