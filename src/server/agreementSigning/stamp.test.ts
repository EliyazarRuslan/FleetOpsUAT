import { createHash } from 'node:crypto';
import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, type PDFPage, PDFRawStream,
} from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { makeScanPdf } from '../../../tests/fixtures/agreementSigning/makeScanPdf';
import { stampAgreement, type StampInput } from './stamp';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function fixture(options: Parameters<typeof makeScanPdf>[0] = {}): Promise<StampInput> {
  const original = await makeScanPdf(options);
  const signaturePng = await sharp({
    create: { width: 400, height: 160, channels: 3, background: 'white' },
  }).png().toBuffer();
  return {
    original, signaturePng, signPage: 1, box: { x: 318, y: 570, w: 166, h: 110 },
    signer: { name: 'René Sample', designation: 'Manager', nric: { last4: '123A' } },
    witnessName: 'Staff 林', signedAt: new Date('2026-12-16T16:05Z'), receivedAt: new Date('2026-12-16T17:06Z'),
    record: {
      jobId: 'JOB-1', plate: 'TEST1', filename: 'Scan.pdf',
      originalSha256: sha256(original), signatureSha256: sha256(signaturePng),
    },
  };
}

function content(page: PDFPage) {
  const streams = page.node.lookup(PDFName.Contents, PDFArray);
  return streams.asArray().map(ref => {
    const stream = page.doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) throw new Error('Expected a PDF stream');
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
  }).join('\n');
}

function textRuns(page: PDFPage) {
  return Array.from(content(page).matchAll(/^([-\d. ]+) Tm\s+<([0-9A-F]+)> Tj/gm), match => ({
    matrix: match[1].split(' ').map(Number),
    text: Buffer.from(match[2], 'hex').toString('latin1'),
  }));
}

function signatureMatrices(page: PDFPage) {
  // pdf-lib emits translation, rotation, scale and skew before each image Do.
  return Array.from(content(page).matchAll(/^([-\d. ]+) cm$/gm), match =>
    match[1].split(' ').map(Number)).slice(-4);
}

function imageCount(page: PDFPage) {
  const objects = page.node.Resources()!.lookup(PDFName.XObject, PDFDict);
  return objects.values().filter(ref => {
    const stream = page.doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) throw new Error('Expected a PDF stream');
    return stream.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image');
  }).length;
}

const stamp = async (input: StampInput) => PDFDocument.load(await stampAgreement(input));

describe('stampAgreement', () => {
  it('adds a Multiply image only to the chosen page and appends an A4 signing record', async () => {
    const input = await fixture({ pages: 2, scannerTextBlock: 'empty' });
    const before = await PDFDocument.load(input.original);
    const doc = await stamp({ ...input, signPage: 2 });
    expect(doc.getPageCount()).toBe(before.getPageCount() + 1);
    const [first, signed, record] = doc.getPages();
    expect(content(first)).toEqual(content(before.getPage(0)));
    expect(imageCount(signed)).toBe(imageCount(before.getPage(1)) + 1);
    const states = signed.node.Resources()!.lookup(PDFName.of('ExtGState'), PDFDict);
    expect(states.values().some(ref => doc.context.lookup(ref, PDFDict).lookup(PDFName.of('BM'))
      === PDFName.of('Multiply'))).toBe(true);
    expect(content(signed)).toMatch(/3 Tr\s+ET\s+Q\s+q/);
    expect(record.getSize()).toEqual({ width: 595.28, height: 841.89 });
    const runs = textRuns(record).map(run => run.text);
    expect(runs).toEqual(expect.arrayContaining([
      'Signing record', 'Job', 'Plate', 'Document', ...Object.values(input.record),
      'Signed by', 'René Sample', 'Designation', 'Manager', 'ID', 'XXXXX123A', 'Witness', 'Staff ?',
      'Signed on device (SGT)', '17 Dec 2026 00:05', 'Received by server (SGT)', '17 Dec 2026 01:06',
      'Original SHA-256', 'Signature SHA-256', 'Signed electronically on FleetOps CCR app',
    ]));
  });

  it('preserves spaces in the original filename and omits free-form ID notes on both pages', async () => {
    const input = await fixture();
    const filename = 'Sample  2.pdf';
    const doc = await stamp({
      ...input, record: { ...input.record, filename },
      signer: { ...input.signer, designation: '', nric: { noNric: true, idNote: 'no id shown' } },
    });
    for (const page of doc.getPages()) {
      const text = textRuns(page).map(run => run.text);
      expect(text).toContain('N/A');
      expect(text.join(' ')).not.toContain('no id shown');
    }
    expect(textRuns(doc.getPage(1)).map(run => run.text)).toContain(filename);
  });

  it('fits a 100-character name on the form without losing any characters on the record', async () => {
    const input = await fixture();
    const name = 'W'.repeat(100);
    const [signed, record] = (await stamp({ ...input, signer: { ...input.signer, name } })).getPages();
    expect(textRuns(signed)[0].text).toBe(name);
    const scaling = content(signed).match(/([\d.]+) Tz/g);
    expect(scaling).toHaveLength(1);
    expect(parseFloat(scaling![0])).toBeCloseTo((595.44 - 352) / (9 * 0.944), 1);
    expect(textRuns(record).map(run => run.text).join('')).toContain(name);
  });

  it('anchors the scaled values to a slightly moved box', async () => {
    const input = await fixture({ size: [297.72, 421.2] });
    const page = (await stamp({ ...input, box: { x: 164, y: 295, w: 83, h: 55 } })).getPage(0);
    expect(textRuns(page).map(run => run.matrix.slice(4))).toEqual([
      [181, 287.5], [192, 281.5], [187, 275.5], [183, 253.5], [183, 241.5],
    ]);
  });

  it('centres the fitted PNG and uses the five measured baselines, leaving witness ID blank', async () => {
    const page = (await stamp(await fixture())).getPage(0);
    const [translate, , scale] = signatureMatrices(page);
    expect(translate.slice(4)).toEqual([318, 591.8]);
    expect(scale[0]).toBeCloseTo(166);
    expect(scale[3]).toBeCloseTo(66.4);
    expect(textRuns(page).map(({ text, matrix }) => [text, ...matrix.slice(4)])).toEqual([
      ['René Sample', 352, 555], ['Manager', 374, 543], ['XXXXX123A', 364, 531],
      ['Staff ?', 356, 487], ['17 Dec 2026 00:05', 356, 463],
    ]);
  });

  it('adds CropBox offsets to the exact-fit image and to every line of the moved block', async () => {
    const input = await fixture({ cropOffset: [20, 30] });
    const page = (await stamp({ ...input, box: { x: 100, y: 200, w: 150, h: 60 } })).getPage(0);
    expect(signatureMatrices(page)[0].slice(4)).toEqual([120, 230]);
    expect(textRuns(page).map(run => run.matrix.slice(4))).toEqual([
      [120, 218], [120, 208], [120, 198], [120, 188], [120, 178],
    ]);
  });

  it.each([
    [90, 0, 1, 187, 200, 262, 200],
    [180, -1, 0, 250, 260, 250, 272],
    [270, 0, -1, 163, 260, 88, 260],
  ] as const)('keeps ink and text upright at %i degrees', async (rotate, cos, sin, x, y, tx, ty) => {
    const input = await fixture({ rotate });
    const page = (await stamp({ ...input, box: { x: 100, y: 200, w: 150, h: 60 } })).getPage(0);
    const [translate, rotation, scale] = signatureMatrices(page);
    expect(translate.slice(4)).toEqual([x, y]);
    expect(rotation[0]).toBeCloseTo(cos);
    expect(rotation[1]).toBeCloseTo(sin);
    expect(scale[0]).toBe(rotate === 180 ? 150 : 60);
    expect(scale[3]).toBe(rotate === 180 ? 60 : 24);
    const name = textRuns(page)[0].matrix;
    expect(name[0]).toBeCloseTo(cos);
    expect(name[1]).toBeCloseTo(sin);
    expect(name.slice(4)).toEqual([tx, ty]);
  });
});
