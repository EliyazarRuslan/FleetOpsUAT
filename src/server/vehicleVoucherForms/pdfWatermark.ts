import { degrees, type PDFFont, type PDFPage } from 'pdf-lib';
import { FAINT, safeLine } from '@/server/pdf/houseStyle';

const WATERMARK_SIZE = 56;
const WATERMARK_ANGLE_DEG = 35;
const WATERMARK_OPACITY = 0.1;

/**
 * Stamp `text` large and diagonal across the centre of `page`, in the faint ink
 * at low opacity. Draw it after the page's content so it never changes layout.
 */
export function drawWatermark(page: PDFPage, font: PDFFont, text: string): void {
  const line = safeLine(text);
  const { width, height } = page.getSize();
  const w = font.widthOfTextAtSize(line, WATERMARK_SIZE);
  const rad = (WATERMARK_ANGLE_DEG * Math.PI) / 180;
  // pdf-lib rotates about the text origin: shift it so the text's midpoint lands on the page centre.
  const half = w / 2;
  const capHalf = (font.heightAtSize(WATERMARK_SIZE, { descender: false }) * 0.7) / 2;
  page.drawText(line, {
    x: width / 2 - half * Math.cos(rad) + capHalf * Math.sin(rad),
    y: height / 2 - half * Math.sin(rad) - capHalf * Math.cos(rad),
    size: WATERMARK_SIZE,
    font,
    color: FAINT,
    opacity: WATERMARK_OPACITY,
    rotate: degrees(WATERMARK_ANGLE_DEG),
  });
}
