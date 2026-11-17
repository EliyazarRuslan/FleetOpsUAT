// Test helper: the text a voucher PDF prints, in drawing order, one entry per page.
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

/** Operands of `<hex> Tj` / `(literal) Tj` shows; WinAnsi bytes read as Latin-1. */
const SHOW = /<([0-9a-fA-F]*)>\s*Tj|\(((?:\\.|[^\\)])*)\)\s*Tj/g;

function decodeShow(hex: string | undefined, literal: string | undefined): string {
  if (hex !== undefined) return Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex').toString('latin1');
  return (literal ?? '').replace(/\\(.)/g, '$1');
}

/** Printed text per page. Words drawn separately are joined with one space. */
export async function extractPdfPages(pdf: Buffer): Promise<string[]> {
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    const words: string[] = [];
    for (const ref of refs) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      const source = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      for (const match of source.matchAll(SHOW)) words.push(decodeShow(match[1], match[2]));
    }
    return words.join(' ');
  });
}

/** The whole document's printed text, whitespace-collapsed. */
export async function extractPdfText(pdf: Buffer): Promise<string> {
  return (await extractPdfPages(pdf)).join(' ').replace(/\s+/g, ' ');
}

export interface PdfTextRun { text: string; bold: boolean; x: number; y: number }
export interface PdfStroke { x1: number; y1: number; x2: number; y2: number }

const TEXT_OP = /\/(\S+) [\d.]+ Tf[\s\S]*?1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\s*<([0-9a-fA-F]*)> Tj/g;
const STROKE_OP = /([\d.-]+) ([\d.-]+) m\s+([\d.-]+) ([\d.-]+) l\s+S\b/g;

/** Every text run (with its font weight and baseline origin) and straight stroke, per page. */
export async function extractPdfShapes(pdf: Buffer): Promise<{ runs: PdfTextRun[]; strokes: PdfStroke[] }[]> {
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    const runs: PdfTextRun[] = [];
    const strokes: PdfStroke[] = [];
    for (const ref of refs) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      const source = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      for (const m of source.matchAll(TEXT_OP)) {
        runs.push({ text: decodeShow(m[4], undefined), bold: m[1].startsWith('Helvetica-Bold'), x: Number(m[2]), y: Number(m[3]) });
      }
      for (const m of source.matchAll(STROKE_OP)) {
        strokes.push({ x1: Number(m[1]), y1: Number(m[2]), x2: Number(m[3]), y2: Number(m[4]) });
      }
    }
    return { runs, strokes };
  });
}
