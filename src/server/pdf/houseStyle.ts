/**
 * Goldbell house style for server-rendered PDFs (pdf-lib): A4 geometry, the
 * palette (literal mirrors of the globals.css design tokens — pdf-lib has no
 * CSS variables), WinAnsi-safe text, the brand mark and the page footer.
 * Shared by the voucher forms and the vendor-portal quotations so every
 * printed document reads as one product.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { rgb, StandardFonts, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { runtimeRoot } from '@/lib/runtimeRoots';
import { TENANT } from '@/lib/tenant';

/* ── Geometry ──────────────────────────────────────────────────────────── */

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const MARGIN = 40;
export const CONTENT_W = PAGE_W - MARGIN * 2;
/** Gold rule painted along the bottom edge of the masthead. */
export const GOLD_RULE_H = 3;

export const ADDRESS_LINES = [
  `${TENANT.legalName}  ·  ${TENANT.address}`,
  `Tel ${TENANT.phone}  ·  ${TENANT.website}`,
];

/* ── Palette (literal mirrors of the globals.css design tokens) ─────────── */

/** `--color-charcoal` #1C1C1E */
export const CHARCOAL = rgb(0.11, 0.11, 0.12);
/** `--color-primary` #F5A623 */
export const GOLD = rgb(0.961, 0.651, 0.137);
/** Deep gold #D48E1A — the pressed/darker end of the brand ramp. */
export const GOLD_DEEP = rgb(0.831, 0.557, 0.102);
/** `--color-cream` / `--color-surface` #F5F0EB */
export const CREAM = rgb(0.961, 0.941, 0.922);
/** `--color-warm-border` #E8E0D8 */
export const WARM_BORDER = rgb(0.91, 0.878, 0.847);
export const WHITE = rgb(1, 1, 1);
export const INK = rgb(0.1, 0.1, 0.1);
export const MUTED = rgb(0.45, 0.45, 0.45);
export const FAINT = rgb(0.62, 0.62, 0.62);
/** `--color-success` #15803D — the "signed" affirmation on signature cards. */
export const SUCCESS = rgb(0.082, 0.502, 0.239);
/** Muted text on the charcoal masthead. */
export const ON_DARK_MUTED = rgb(0.72, 0.72, 0.73);

/* ── Text safety ───────────────────────────────────────────────────────── */

/** Characters the standard WinAnsi fonts cannot encode, mapped to look-alikes. */
const REPLACEMENTS: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'",
  '“': '"', '”': '"', '„': '"',
  '–': '-', '—': '-', '−': '-',
  '•': '*', '…': '...', ' ': ' ',
};

/** C0 / DEL / C1 controls: Helvetica's WinAnsi cannot encode most of them. */
const isControl = (code: number): boolean => code < 0x20 || (code >= 0x7f && code <= 0x9f);

/**
 * Make one line safe to draw with the standard (WinAnsi) fonts: control chars
 * become spaces, known look-alikes are transliterated, and anything outside
 * printable Latin-1 (emoji, CJK, …) becomes '?'. The output is always
 * encodable, so drawing / measuring it never throws.
 */
export function safeLine(text: string): string {
  let out = '';
  for (const ch of text.replace(/[\r\n\t]+/g, ' ')) {
    const mapped = REPLACEMENTS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if (isControl(code)) out += ' ';
    else out += code <= 0xff ? ch : '?';
  }
  return out;
}

/* ── Fonts ─────────────────────────────────────────────────────────────── */

export interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

export async function embedHouseFonts(doc: PDFDocument): Promise<Fonts> {
  return {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

export function rightAlignedX(text: string, font: PDFFont, size: number): number {
  return PAGE_W - MARGIN - font.widthOfTextAtSize(safeLine(text), size);
}

/** "01 Aug 2026, 09:00" in SGT, or '' for null / unparseable. */
export function formatStamp(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-SG', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

/* ── Brand mark ────────────────────────────────────────────────────────── */

/** Vertically centre a plate of `height` inside a band of `bandH`. */
export function plateY(bandH: number, height: number): number {
  return PAGE_H - bandH + (bandH - height) / 2;
}

/**
 * The mark sits on a white plate so the red wordmark keeps its contrast against
 * the charcoal masthead. Returns the plate's right edge so the caller can lay
 * text beside it — `MARGIN` when there is no mark to draw.
 */
export function drawBrandMarkOn(
  page: PDFPage,
  logo: PDFImage | null,
  y: number,
  plateW: number,
  plateH: number,
): number {
  if (!logo) return MARGIN;

  page.drawRectangle({
    x: MARGIN, y, width: plateW, height: plateH, color: WHITE,
  });
  const pad = plateW > 30 ? 6 : 3;
  const scale = Math.min(
    (plateW - pad * 2) / logo.width,
    (plateH - pad * 2) / logo.height,
  );
  const width = logo.width * scale;
  const height = logo.height * scale;
  page.drawImage(logo, {
    x: MARGIN + (plateW - width) / 2,
    y: y + (plateH - height) / 2,
    width,
    height,
  });
  return MARGIN + plateW;
}

/**
 * PNG rasterisation of `public/goldbell-group-logo.svg` — pdf-lib cannot embed
 * SVG, so the mark ships as a pre-rendered raster asset alongside it.
 */
const LOGO_PATH = path.join(runtimeRoot(), 'public', 'goldbell-group-logo.png');

/**
 * Embed the group mark for this document, or null when the asset is missing or
 * unreadable — a deployment without it still produces a valid document, just
 * with a wordmark-only masthead.
 */
export async function embedBrandMark(doc: PDFDocument, tag: string): Promise<PDFImage | null> {
  try {
    return await doc.embedPng(await fs.readFile(LOGO_PATH));
  } catch (error) {
    console.error(`[${tag}] brand mark unavailable:`, error);
    return null;
  }
}

/* ── Footer ────────────────────────────────────────────────────────────── */

/** Hairline + "GOLDBELL CAR RENTAL" + optional note left, "Page x of y" right. */
export function renderPageNumbers(pages: PDFPage[], fonts: Fonts, note?: string): void {
  pages.forEach((page, index) => {
    const label = `Page ${index + 1} of ${pages.length}`;
    page.drawLine({
      start: { x: MARGIN, y: 38 },
      end: { x: PAGE_W - MARGIN, y: 38 },
      thickness: 0.5,
      color: WARM_BORDER,
    });
    page.drawText('GOLDBELL CAR RENTAL', {
      x: MARGIN, y: 26, size: 6.5, font: fonts.bold, color: FAINT,
    });
    if (note) {
      page.drawText(safeLine(note), {
        x: MARGIN + fonts.bold.widthOfTextAtSize('GOLDBELL CAR RENTAL', 6.5) + 10,
        y: 26, size: 6.5, font: fonts.regular, color: FAINT,
      });
    }
    page.drawText(label, {
      x: rightAlignedX(label, fonts.regular, 6.5),
      y: 26, size: 6.5, font: fonts.regular, color: FAINT,
    });
  });
}
