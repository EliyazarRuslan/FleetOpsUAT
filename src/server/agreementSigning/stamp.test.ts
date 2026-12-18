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
  it.each([0, 3, 1.5])('rejects page %s in a two-page scan', async signPage => {
    const input = await fixture({ pages: 2 });
    await expect(stampAgreement({ ...input, signPage })).rejects.toThrow();
  });

  it.each([
    ['originalSha256', 'AGREEMENT_SIGN_ORIGINAL_HASH_MISMATCH'],
    ['signatureSha256', 'AGREEMENT_SIGN_SIGNATURE_HASH_MISMATCH'],
  ] as const)('refuses to attest a mismatched %s', async (field, message) => {
    const input = await fixture();
    const record = { ...input.record, [field]: '0'.repeat(64) };
    await expect(stampAgreement({ ...input, record })).rejects.toThrow(message);
  });

  it('accepts matching uppercase SHA-256 digests', async () => {
    const input = await fixture();
    const record = {
      ...input.record,
      originalSha256: input.record.originalSha256.toUpperCase(),
      signatureSha256: input.record.signatureSha256.toUpperCase(),
    };
    expect((await stamp({ ...input, record })).getPageCount()).toBe(2);
  });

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

  it.each([39, 43])('wraps at word boundaries after %i wide characters without leading spaces', async count => {
    const input = await fixture();
    const prefix = 'W'.repeat(count);
    const signer = { ...input.signer, designation: prefix + '   Operations Manager' };
    const doc = await stamp({ ...input, signer });
    const lines = textRuns(doc.getPage(1)).map(run => run.text);
    const start = lines.indexOf('Designation') + 1;
    expect(lines.slice(start, start + 2)).toEqual([prefix, 'Operations Manager']);
  });

  it('keeps wrapped fields and both hashes above the footer at the stored length limits', async () => {
    const input = await fixture();
    // Two of these words are just wider than the record column.
    const words = (length: number) => ('W'.repeat(22) + ' ').repeat(12).slice(0, length).trim();
    const doc = await stamp({
      ...input,
      record: { ...input.record, filename: words(251) + '.pdf' },
      signer: { ...input.signer, name: words(100), designation: words(100) },
      witnessName: words(200),
    });
    const runs = textRuns(doc.getPage(1));
    const hash = runs.find(run => run.text === input.record.signatureSha256)!;
    const footer = runs.find(run => run.text === 'Signed electronically on FleetOps CCR app')!;
    expect(hash.matrix[5]).toBeGreaterThan(footer.matrix[5] + 20);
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
    [90, { x: 162.4, y: 318, w: 110, h: 166 }],
    [180, { x: 111.44, y: 162.4, w: 166, h: 110 }],
    [270, { x: 570, y: 111.44, w: 110, h: 166 }],
  ] as const)('uses the displayed A4 Hirer baselines at %i degrees', async (rotate, box) => {
    const input = await fixture({
      rotate, size: rotate === 180 ? [595.44, 842.4] : [842.4, 595.44], cropOffset: [20, 30],
    });
    const page = (await stamp({ ...input, box })).getPage(0);
    // Project the stamped PDF positions into the viewer's upright A4 frame.
    const displayed = (matrix: number[]) => {
      const x = matrix[4] - 20;
      const y = matrix[5] - 30;
      if (rotate === 90) return [y, 842.4 - x];
      if (rotate === 180) return [595.44 - x, 842.4 - y];
      return [595.44 - y, x];
    };
    const positions = [signatureMatrices(page)[0], ...textRuns(page).map(run => run.matrix)];
    expect(positions.map(matrix => displayed(matrix).map(n => Number(n.toFixed(3))))).toEqual([
      [318, 591.8], [352, 555], [374, 543], [364, 531], [356, 487], [356, 463],
    ]);
  });

  it('keeps a displayed 166 by 40 box at its requested height on a sideways scan', async () => {
    const input = await fixture({ rotate: 90, size: [842.4, 595.44] });
    const box = { x: 200, y: 100, w: 40, h: 166 };
    const page = (await stamp({ ...input, box })).getPage(0);
    const [translate, , scale] = signatureMatrices(page);
    expect([scale[0], scale[3]]).toEqual([100, 40]);
    expect(translate.slice(4)).toEqual([240, 133]);
    expect(textRuns(page)[0].matrix.slice(4)).toEqual([252, 100]);
  });

  it('enforces minimum displayed width and clamps to the displayed right edge', async () => {
    const input = await fixture({ rotate: 270, size: [800, 600] });
    const box = { x: 200, y: 0, w: 100, h: 30 };
    const page = (await stamp({ ...input, box })).getPage(0);
    const [translate, , scale] = signatureMatrices(page);
    expect([scale[0], scale[3]]).toEqual([60, 24]);
    expect(translate.slice(4)).toEqual([238, 60]);
    expect(textRuns(page)[0].matrix.slice(4)).toEqual([188, 60]);
  });

  it.each([90, 180, 270] as const)('uses a compact block when the raw default is displaced at %i degrees', async rotate => {
    const page = (await stamp(await fixture({ rotate }))).getPage(0);
    const positions = textRuns(page).map(run => run.matrix.slice(4));
    const step = { 90: [10, 0], 180: [0, 10], 270: [-10, 0] }[rotate];
    const [x, y] = positions[0];
    expect(positions).toEqual(Array.from({ length: 5 }, (_, i) => [
      x + i * step[0], y + i * step[1],
    ]));
  });

  it.each([
    [90, 0, 1, 187, 200, 262, 200],
    // At 180° the displayed box starts at (345.44, 582.4). All four edges
    // are within 40 pt of the Hirer box, so the name uses (+34, -15).
    [180, -1, 0, 250, 260, 216, 275],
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
