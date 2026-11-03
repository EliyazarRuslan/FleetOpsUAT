// Font-independent text for the photo stamp. The band text is laid out from
// pre-extracted glyph OUTLINES (stampGlyphs.ts, generated from the repo's
// Inter Tight, SIL OFL 1.1) and emitted as SVG <path>s, so librsvg needs no
// system font: the node:24-alpine runtime image installs no font packages,
// and sharp's `text` input would still go through fontconfig/pango. Chosen
// over shipping a TTF + fontconfig because it has no native font dependency
// at all. Glyph data never contains user text, so there is nothing to escape
// — user input only selects which pre-built paths are drawn.
import { STAMP_FONT } from './stampGlyphs';

const FALLBACK = '?';
const ELLIPSIS = '…';

type Glyph = readonly [advance: number, path: string];

function glyphFor(ch: string): Glyph {
  return STAMP_FONT.glyphs[ch] ?? STAMP_FONT.glyphs[FALLBACK];
}

/** Rendered width in px of `text` at `fontSize` px. */
export function measureText(text: string, fontSize: number): number {
  const units = Array.from(text).reduce((sum, ch) => sum + glyphFor(ch)[0], 0);
  return (units * fontSize) / STAMP_FONT.unitsPerEm;
}

/** `text`, or its longest prefix + "…" that fits `maxWidth` px. */
export function fitText(text: string, maxWidth: number, fontSize: number): string {
  if (measureText(text, fontSize) <= maxWidth) return text;
  const chars = Array.from(text);
  const budget = maxWidth - measureText(ELLIPSIS, fontSize);
  let width = 0;
  let n = 0;
  while (n < chars.length) {
    const w = measureText(chars[n], fontSize);
    if (width + w > budget) break;
    width += w;
    n += 1;
  }
  return `${chars.slice(0, Math.max(1, n)).join('').trimEnd()}${ELLIPSIS}`;
}

/** Baseline y that vertically centres capitals in a box of `height` px. */
export function centredBaseline(height: number, fontSize: number): number {
  return height / 2 + (STAMP_FONT.capHeight * fontSize) / STAMP_FONT.unitsPerEm / 2;
}

const r2 = (n: number): string => String(Math.round(n * 100) / 100);

/** One <path> per visible glyph, starting at (x, baseline), filled with `fill`. */
export function textToSvgPaths(text: string, x: number, baseline: number, fontSize: number, fill: string): string {
  const scale = fontSize / STAMP_FONT.unitsPerEm;
  let pen = x;
  const parts: string[] = [];
  for (const ch of Array.from(text)) {
    const [advance, d] = glyphFor(ch);
    if (d) parts.push(`<path transform="translate(${r2(pen)} ${r2(baseline)}) scale(${scale} ${-scale})" d="${d}"/>`);
    pen += advance * scale;
  }
  return `<g fill="${fill}">${parts.join('')}</g>`;
}
