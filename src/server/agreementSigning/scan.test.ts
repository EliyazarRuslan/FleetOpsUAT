import { deflateSync } from 'node:zlib';
import {
  decodePDFRawStream, degrees, EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef,
} from 'pdf-lib';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectPdf, extractPageImages } from './scan';
import { makeScanPdf } from '../../../tests/fixtures/agreementSigning/makeScanPdf';

afterEach(() => vi.restoreAllMocks());

// Exercise scanner-style content streams independently of pdf-lib's drawImage helper.
async function rawScan({
  content = ['q 100 0 0 60 0 0 cm /Im1 Do Q'],
  color = 'DeviceRGB',
  extra = {},
}: { content?: string[]; color?: string; extra?: Record<string, string | boolean | number> } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([100, 60]);
  const ctx = doc.context;
  const channels = color === 'DeviceGray' ? 1 : 3;
  const pixels = Buffer.alloc(100 * 60 * channels, 220);
  pixels.fill(30, 0, pixels.length / 2);
  const image = ctx.flateStream(pixels, {
    Type: 'XObject', Subtype: 'Image', Width: 100, Height: 60,
    ColorSpace: color, BitsPerComponent: 8, ...extra,
  });
  if (typeof extra.Filter === 'string') image.dict.set(PDFName.of('Filter'), PDFName.of(extra.Filter));
  const ref = ctx.register(image);
  page.node.set(PDFName.Resources, ctx.obj({ XObject: { Im1: ref, Unused: ref } }));
  page.node.set(PDFName.Contents, ctx.obj(content.map((s) => ctx.register(ctx.flateStream(s)))));
  return doc.save();
}

describe('inspectPdf', () => {
  it('recognises every page of a two-page A4 scan', async () => {
    const page = { width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 };
    expect(await inspectPdf(await makeScanPdf({ pages: 2 }))).toEqual({
      ok: true, pageCount: 2, scanned: true, pages: [page, page],
    });
  });

  it('reports unrotated CropBox dimensions, offsets and page rotation', async () => {
    const bytes = await makeScanPdf({ size: [300, 400], cropOffset: [14, 30], rotate: 90 });
    expect(await inspectPdf(bytes)).toMatchObject({
      scanned: true, pages: [{ width: 300, height: 400, cropX: 14, cropY: 30, rotate: 90 }],
    });
  });

  it('does not offer signing for text or a single mixed page', async () => {
    expect(await inspectPdf(await makeScanPdf({ vector: true }))).toMatchObject({ ok: true, scanned: false });
    const doc = await PDFDocument.load(await makeScanPdf({ pages: 2 }));
    doc.getPage(1).drawText('Synthetic overlay');
    expect(await inspectPdf(await doc.save())).toMatchObject({ ok: true, pageCount: 2, scanned: false });
  });

  it.each(['empty', 'invisibleOcr'] as const)('accepts and previews a scanner %s text stream', async (scannerTextBlock) => {
    const bytes = await makeScanPdf({ scannerTextBlock });
    const page = (await PDFDocument.load(bytes)).getPage(0);
    const contents = page.node.lookup(PDFName.Contents, PDFArray);
    expect(contents.size()).toBe(2);
    const block = decodePDFRawStream(contents.lookup(1, PDFRawStream)).decode();
    const empty = scannerTextBlock === 'empty';
    expect(Buffer.from(block).toString('latin1')).toBe(empty
      ? 'BT\n/F12 1 Tf\n3 Tr\nET\n' : 'BT /F1 12 Tf 3 Tr (HELLO) Tj ET');
    expect(page.node.Resources()?.lookup(PDFName.Font, PDFDict).has(PDFName.of(empty ? 'F12' : 'F1'))).toBe(true);
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned: true });
    const [preview] = await extractPageImages(bytes);
    expect(await sharp(preview).metadata()).toMatchObject({ format: 'jpeg', width: 800 });
  });

  it('rejects visible text in the second scanner stream', async () => {
    const bytes = await makeScanPdf({ scannerTextBlock: 'visible' });
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned: false });
    await expect(extractPageImages(bytes)).rejects.toThrow('Only scanned PDFs');
  });

  it.each(['(a)Tj', '[(a) -12 <62>]TJ', "(a)'", '1 2 (a)"'])('checks render mode at %s', async (show) => {
    const scan = (mode: string) => rawScan({ content: [
      'q 100 0 0 60 0 0 cm /Im1 Do Q', 'BT /F1 12 Tf 3 Tr', mode + ' ' + show + ' ET',
    ] });
    expect(await inspectPdf(await scan(''))).toMatchObject({ scanned: true });
    expect(await inspectPdf(await scan('7 Tr'))).toMatchObject({ scanned: false });
  });

  it.each([
    ['BT ET', true],
    ['BT (text) Tj 3 Tr ET', false],
    ['BT 3 Tr ET BT 20 40 Td (a) Tj ET', true],
    ['q BT 3 Tr ET Q BT (a) Tj ET', false],
    ['BT 3 Tr ET q BT 0 Tr ET Q BT (a) Tj ET', true],
    ['BT 3 Tr (0 Tr % /Im1 Do (nested) \\) Tj) Tj ET', true],
    ['BT 3 Tr (a) Tj 0 Tr (b) Tj ET', false],
  ] as const)('tracks text state and skips literal contents in %s', async (text, scanned) => {
    const bytes = await rawScan({ content: ['q 100 0 0 60 0 0 cm /Im1 Do Q', text] });
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned });
  });

  it('distinguishes invalid magic from a broken PDF', async () => {
    expect(await inspectPdf(Buffer.from('hello'))).toEqual({
      ok: false, code: 'NOT_PDF', message: 'This file is not a PDF.',
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await inspectPdf(Buffer.from('%PDF-1.7\n%%EOF'))).toEqual({
      ok: false, code: 'UNREADABLE', message: "This PDF can't be read.",
    });
  });

  it('exercises the encrypted trailer through the actual pdf-lib loader', async () => {
    const bytes = await makeScanPdf({ encrypted: true });
    await expect(PDFDocument.load(bytes)).rejects.toThrow(new EncryptedPDFError().message);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await inspectPdf(bytes)).toEqual({
      ok: false, code: 'ENCRYPTED', message: "Password-protected PDFs can't be signed.",
    });
  });

  it('rejects nested AcroForm signature fields even before they have a value', async () => {
    const doc = await PDFDocument.load(await makeScanPdf());
    const sig = doc.context.register(doc.context.obj({ FT: 'Sig' }));
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [{ Kids: [sig] }] }));
    expect(await inspectPdf(await doc.save())).toEqual({
      ok: false, code: 'HAS_SIGNATURES', message: 'This PDF already has digital signatures.',
    });
  });

  it('accepts 30 pages and rejects 31', async () => {
    expect(await inspectPdf(await makeScanPdf({ pages: 30 }))).toMatchObject({ ok: true, scanned: true });
    expect(await inspectPdf(await makeScanPdf({ pages: 31 }))).toEqual({
      ok: false, code: 'TOO_MANY_PAGES', message: "PDFs over 30 pages can't be signed.",
    });
  });

  it('rejects a Flate stream whose pixel count disagrees with the image dictionary', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const bytes = await rawScan({ extra: { Width: 101 } });
    expect(await inspectPdf(bytes)).toMatchObject({ ok: false, code: 'UNREADABLE' });
  });

  it('combines transforms across streams with save/restore and 2 pt tolerance', async () => {
    const bytes = await rawScan({ content: [
      'q 1 0 0 1 15 0 cm Q % BT /Unused Do\nq 1 0 0 1 2 2 cm', '96 0 0 56 0 0 cm/Im1 Do Q',
    ] });
    expect(await inspectPdf(bytes)).toMatchObject({ scanned: true });
  });

  it.each([
    'q 100 0 0 60 3 0 cm /Im1 Do Q',
    'q 95 0 0 60 0 0 cm /Im1 Do Q',
    'q 100 0 0 60 0 0 cm /Im1 Do /Im1 Do Q',
    'q 100 0 0 60 0 0 cm /Missing Do Q',
    'q 100 0 0 60 0 0 cm Q',
  ])('checks actual placement and draws for %s', async (stream) => {
    expect(await inspectPdf(await rawScan({ content: [stream] }))).toMatchObject({ ok: true, scanned: false });
  });

  it.each<Record<string, string | boolean | number>>([
    { ColorSpace: 'DeviceCMYK' }, { ColorSpace: 'Indexed' },
    { Filter: 'JBIG2Decode' }, { Filter: 'JPXDecode' },
    { Mask: 'Mask' }, { SMask: 'Mask' }, { ImageMask: true }, { BitsPerComponent: 1 },
  ])('excludes unsupported image properties %o', async (extra) => {
    expect(await inspectPdf(await rawScan({ extra }))).toMatchObject({ ok: true, scanned: false });
  });
});

describe('PDF decoding limits', () => {
  const limit = 4 * 1024 * 1024;

  async function checkNotScanned(bytes: Uint8Array) {
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned: false });
    await expect(extractPageImages(bytes)).rejects.toThrow('Only scanned PDFs');
  }

  async function checkUnreadable(bytes: Uint8Array) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await inspectPdf(bytes)).toMatchObject({ ok: false, code: 'UNREADABLE' });
    await expect(extractPageImages(bytes)).rejects.toThrow();
  }

  it('stops a small compressed content stream above 4 MiB', async () => {
    const doc = await PDFDocument.load(await rawScan());
    const data = deflateSync(Buffer.alloc(2 * limit, 32));
    const stream = doc.context.stream(data, { Filter: 'FlateDecode' });
    doc.getPage(0).node.set(PDFName.Contents, doc.context.register(stream));
    const bytes = await doc.save();
    expect(bytes.byteLength).toBeLessThan(20_000);
    await checkNotScanned(bytes);
  });

  it('counts every appearance of the same content reference', async () => {
    const doc = await PDFDocument.load(await rawScan());
    const ref = doc.context.register(doc.context.flateStream(Buffer.alloc(1024, 32)));
    doc.getPage(0).node.set(PDFName.Contents, doc.context.obj(Array(5000).fill(ref)));
    await checkNotScanned(await doc.save());
  });

  it.each([0, 1])('counts compressed and unfiltered bytes together at 4 MiB + %i', async (extra) => {
    const doc = await PDFDocument.load(await rawScan());
    const ctx = doc.context;
    const draw = 'q 100 0 0 60 0 0 cm /Im1 Do Q';
    const first = ctx.stream(deflateSync(draw), { Filter: ['FlateDecode'] });
    const second = ctx.stream(Buffer.alloc(limit - draw.length + extra, 32));
    doc.getPage(0).node.set(PDFName.Contents, ctx.obj([ctx.register(first), ctx.register(second)]));
    const bytes = await doc.save();
    if (extra) await checkNotScanned(bytes);
    else expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned: true });
  });

  it('treats other content filters as not scanned even if pdf-lib can read them', async () => {
    const doc = await PDFDocument.load(await rawScan());
    const stream = doc.context.stream('712051>', { Filter: 'ASCIIHexDecode' });
    doc.getPage(0).node.set(PDFName.Contents, doc.context.register(stream));
    await checkNotScanned(await doc.save());
  });

  it('refuses the same mismatched JPEG dimensions on inspection and extraction', async () => {
    const doc = await PDFDocument.load(await makeScanPdf());
    const objects = doc.getPage(0).node.Resources()!.lookup(PDFName.XObject, PDFDict);
    const image = doc.context.lookup(objects.values()[0]);
    if (!(image instanceof PDFRawStream)) throw new Error('Expected image stream');
    image.dict.set(PDFName.of('Width'), doc.context.obj(1));
    await checkUnreadable(await doc.save());
  });

  it('stops inflating an image at its declared pixel budget', async () => {
    const doc = await PDFDocument.load(await rawScan());
    const objects = doc.getPage(0).node.Resources()!.lookup(PDFName.XObject, PDFDict);
    const image = doc.context.stream(deflateSync(Buffer.alloc(2 * limit)), {
      Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8, Filter: 'FlateDecode',
    });
    objects.set(PDFName.of('Im1'), doc.context.register(image));
    const bytes = await doc.save();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await inspectPdf(bytes)).toMatchObject({ ok: false, code: 'UNREADABLE' });
    await expect(extractPageImages(bytes)).rejects.toMatchObject({ code: 'ERR_BUFFER_TOO_LARGE' });
  });

  it.each([[1, 62.5], [11, 1]])('excludes extreme CropBoxes of %i by %f points', async (width, height) => {
    const bytes = await makeScanPdf({ size: [width, height] });
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned: false });
    await expect(extractPageImages(bytes)).rejects.toThrow('Only scanned PDFs');
  });

  it('fits a 10:1 page within the preview budget even at a large requested width', async () => {
    const bytes = await makeScanPdf({ size: [100, 1000] });
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, scanned: true });
    const [image] = await extractPageImages(bytes, 10_000);
    const { width, height } = await sharp(image).metadata();
    expect(width * height).toBeLessThanOrEqual(4_000_000);
    expect(Math.max(width, height)).toBeLessThanOrEqual(8000);
    expect(height).toBe(10 * width);
  });

  it.each([[-90, 270], [360, 0]])('normalises /Rotate %i to %i', async (angle, rotate) => {
    const doc = await PDFDocument.load(await rawScan());
    doc.getPage(0).setRotation(degrees(angle));
    const bytes = await doc.save();
    expect(await inspectPdf(bytes)).toMatchObject({ scanned: true, pages: [{ rotate }] });
    const [image] = await extractPageImages(bytes);
    expect((await sharp(image).metadata()).width).toBe(rotate === 270 ? 60 : 100);
  });

  it('skips null and dangling Fields and Kids without missing a signature', async () => {
    const doc = await PDFDocument.load(await rawScan());
    const kids = [null, PDFRef.of(9999), { FT: 'Sig' }];
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [null, { Kids: kids }] }));
    expect(await inspectPdf(await doc.save())).toMatchObject({ ok: false, code: 'HAS_SIGNATURES' });
  });
});

describe('extractPageImages', () => {
  it('returns a bounded JPEG buffer for each page', async () => {
    const images = await extractPageImages(await makeScanPdf({ pages: 2 }));
    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(Buffer.isBuffer(image)).toBe(true);
      expect(image.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
      expect((await sharp(image).metadata()).width).toBeLessThanOrEqual(800);
    }
  });

  it('honours custom preview width after page rotation', async () => {
    const [image] = await extractPageImages(await makeScanPdf({ rotate: 90 }), 320);
    expect(await sharp(image).metadata()).toMatchObject({ width: 320, height: 226 });
  });

  it.each(['DeviceRGB', 'DeviceGray'])('reads Flate %s pixels and crops from the PDF bottom left', async (color) => {
    const doc = await PDFDocument.load(await rawScan({ color }));
    doc.getPage(0).setCropBox(0, 0, 100, 30);
    const bytes = await doc.save();
    expect(await inspectPdf(bytes)).toMatchObject({ scanned: true });
    const [image] = await extractPageImages(bytes);
    expect(await sharp(image).metadata()).toMatchObject({ format: 'jpeg', width: 100, height: 30 });
    expect((await sharp(image).stats()).channels[0].mean).toBeCloseTo(220, -1);
  });

  it('uses the displayed page aspect ratio even when the source JPEG is stretched', async () => {
    const [image] = await extractPageImages(await makeScanPdf({ size: [600, 300] }), 400);
    expect(await sharp(image).metadata()).toMatchObject({ width: 400, height: 200 });
  });

  it('handles a quarter turn in the image matrix itself', async () => {
    const bytes = await rawScan({ content: ['q 0 60 -100 0 100 0 cm /Im1 Do Q'] });
    const [image] = await extractPageImages(bytes, 50);
    expect(await sharp(image).metadata()).toMatchObject({ width: 50, height: 30 });
    const left = await sharp(image).extract({ left: 0, top: 0, width: 10, height: 30 }).raw().toBuffer();
    expect(left[0]).toBeLessThan(50);
  });

  it('keeps a slanted image within the visible CropBox and preview width', async () => {
    const bytes = await rawScan({ content: ['q 100 20 0 80 0 -20 cm /Im1 Do Q'] });
    const [image] = await extractPageImages(bytes, 80);
    expect(await sharp(image).metadata()).toMatchObject({ width: 80, height: 48 });
    const pixels = await sharp(image).greyscale().raw().toBuffer();
    expect(pixels[24 * 80 + 5]).toBeLessThan(50);
    expect(pixels[24 * 80 + 75]).toBeGreaterThan(200);
  });

  it('refuses to extract non-scans', async () => {
    await expect(extractPageImages(await makeScanPdf({ vector: true })))
      .rejects.toThrow('Only scanned PDFs can be signed on the phone for now.');
  });
});
