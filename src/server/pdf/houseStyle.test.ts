import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { safeLine } from './houseStyle';

describe('safeLine', () => {
  it('leaves normal Latin text alone', () => {
    expect(safeLine('Brake pads (front) – café 50% @ $12.50')).toBe('Brake pads (front) - café 50% @ $12.50');
  });
  it.each([
    ['\u0085 NEL', '  NEL'],
    ['DEL\u007f', 'DEL '],
    ['a\u0000b\u001fc', 'a b c'],
    ['C1 \u009b esc', 'C1   esc'],
    ['emoji 🔧', 'emoji ?'],
    ['中文 pad', '?? pad'],
  ])('%j → %j', (input, expected) => {
    expect(safeLine(input)).toBe(expected);
  });

  it('every output is encodable by Helvetica (never throws)', async () => {
    const doc = await PDFDocument.create();
    const fonts = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
    const sample = [
      ...Array.from({ length: 0x3000 }, (_, i) => String.fromCharCode(i)),
      '🔧', '😀', '中文', '�', ' ', '​', '﻿',
    ].join('');
    const safe = safeLine(sample);
    for (const font of fonts) {
      expect(() => font.encodeText(safe)).not.toThrow();
      expect(() => font.widthOfTextAtSize(safe, 8)).not.toThrow();
    }
  });
});
