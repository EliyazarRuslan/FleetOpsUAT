import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fitSignatureName } from './pdfDetailsStrip';

const WIDTH = 233;

describe('fitSignatureName', () => {
  it('keeps a short name at the full size', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold);
    expect(fitSignatureName('Tan Ah Kow', font, 8.5, WIDTH)).toEqual({ text: 'Tan Ah Kow', size: 8.5 });
  });

  it('shrinks the absent-signer name so it stays inside the card, whole', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold);
    const name = 'Customer not present — signed by Muhammad Faizal bin Abdul Rahman';
    const fit = fitSignatureName(name, font, 8.5, WIDTH);
    expect(fit.size).toBeLessThan(8.5);
    expect(font.widthOfTextAtSize(fit.text, fit.size)).toBeLessThanOrEqual(WIDTH);
    expect(fit.text).not.toContain('...');
  });

  it('truncates with an ellipsis only when the minimum size still overflows', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold);
    const fit = fitSignatureName('Customer not present — signed by ' + 'W'.repeat(150), font, 8.5, WIDTH);
    expect(fit.text.endsWith('...')).toBe(true);
    expect(font.widthOfTextAtSize(fit.text, fit.size)).toBeLessThanOrEqual(WIDTH);
  });
});
