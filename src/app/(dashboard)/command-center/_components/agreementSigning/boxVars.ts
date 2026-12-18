/**
 * The signature box on the preview, positioned through CSS custom properties
 * written via the CSSOM (strict CSP: no style attributes from render).
 * Boxes are in displayed page points, origin bottom left; pixels origin top left.
 */
import type { Box } from '@/lib/agreementSigning/box';

export const BOX_VARS = { x: '--box-x', y: '--box-y', w: '--box-w', h: '--box-h' } as const;

const finite = (n: number) => Number.isFinite(n);
const px = (n: number) => `${Math.round(n * 10) / 10}px`;

/** Pixel rectangle (top-left origin) for `box` on a page `pageHeight` points tall, drawn at `scale` px per point. */
export function boxPx(box: Box, pageHeight: number, scale: number) {
  return {
    left: box.x * scale,
    top: (pageHeight - box.y - box.h) * scale,
    width: box.w * scale,
    height: box.h * scale,
  };
}

/** Writes the four variables on `el`. Returns false (and writes nothing) for invalid input. */
export function setBoxVars(el: HTMLElement | null, box: Box, pageHeight: number, scale: number): boolean {
  if (!el || !finite(scale) || !(scale > 0) || !(pageHeight > 0)) return false;
  if (![box.x, box.y, box.w, box.h, pageHeight].every(finite)) return false;
  const r = boxPx(box, pageHeight, scale);
  if (r.width <= 0 || r.height <= 0) return false;
  el.style.setProperty(BOX_VARS.x, px(r.left));
  el.style.setProperty(BOX_VARS.y, px(r.top));
  el.style.setProperty(BOX_VARS.w, px(r.width));
  el.style.setProperty(BOX_VARS.h, px(r.height));
  return true;
}
