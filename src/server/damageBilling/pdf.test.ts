import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { buildSettlementLayout, MAX_PDF_MARK_PHOTOS, MAX_PDF_PHOTOS, MAX_PDF_WALKAROUND_PHOTOS, selectPdfPhotos, type SettlementPdfInput } from './pdfLayout';
import { renderSettlementPdf } from './pdf';

vi.spyOn(console, 'error').mockImplementation(() => {});

const input = (over: Partial<SettlementPdfInput> = {}): SettlementPdfInput => ({
  ref: 'DMG-2026-00012', vehicleNumber: 'SNB4821K', model: 'Toyota Corolla Altis', agreementNo: 'CBVL2512002',
  customerName: 'Acme Logistics', customerCode: 'C001',
  checkOutAt: '2026-10-01T02:00:00.000Z', checkInAt: '2026-10-20T03:00:00.000Z', diagramType: 'CAR',
  readings: {
    out: { odometerKm: 51000, energy: 'FUEL', fuelEighths: 6, batteryPct: null },
    in: { odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null },
  },
  marks: [
    { id: 'm1', zoneLabel: 'Front door (L)', damageType: 'SCRATCH' },
    { id: 'm2', zoneLabel: 'Bonnet', damageType: 'SCRATCH' },
    { id: 'm3', zoneLabel: 'Rear door (L)', damageType: 'SCRATCH' },
  ],
  // A 3-panel scratch package at 3 × 137.00: the per-panel 137.00 must never print.
  lines: [
    { kind: 'SCRATCH', label: 'Scratch repair (3 panels)', markIds: ['m1', 'm2', 'm3'], panelIds: ['front-door-l', 'bonnet', 'rear-door-l'], amount: 411 },
    { kind: 'FUEL', label: 'Fuel top-up (2/8 tank)', markIds: [], panelIds: [], amount: 30 },
    { kind: 'CLEANING', label: 'Cleaning', markIds: [], panelIds: [], amount: 80 },
  ],
  subtotal: 521, gstRate: 0.09, gstAmount: 46.89, total: 567.89,
  photos: [
    { id: 'p1', markId: 'm1', kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/a.jpg', takenAt: null },
    { id: 'p2', markId: 'm2', kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/b.jpg', takenAt: null },
    { id: 'p3', markId: null, kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/vehicle-condition/c.jpg', takenAt: null },
  ],
  signerName: 'Siti Rahman', signedAt: '2026-10-26T04:00:00.000Z',
  ...over,
});

/** Every string drawn on the pages (pdf-lib writes standard-font text as <hex> Tj in flate streams). */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const out: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    let content: string;
    try {
      content = Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1');
    } catch {
      try { content = inflateSync(obj.contents).toString('latin1'); } catch { continue; }
    }
    for (const m of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) out.push(Buffer.from(m[1], 'hex').toString('latin1'));
  }
  return out.join('\n');
}

const jpg = () => sharp({ create: { width: 60, height: 40, channels: 3, background: '#888' } }).jpeg().toBuffer();

describe('buildSettlementLayout', () => {
  it('groups by repair type with panels and mark / photo refs, one package amount, no rate', () => {
    const l = buildSettlementLayout(input());
    expect(l.groups.map((g) => g.title)).toEqual(['Bodywork', 'Fuel and charging', 'Cleaning']);
    const body = l.groups[0].items[0];
    expect(body.amount).toBe('S$411.00');
    expect(body.notes[0]).toMatch(/^Panels: .+, .+, .+/);
    expect(body.notes[1]).toBe('Marks 1, 2, 3 · Photos 1, 2');
    expect(JSON.stringify(l)).not.toContain('137');
    expect(l.totals).toEqual([['Subtotal', 'S$521.00'], ['GST 9%', 'S$46.89'], ['Total payable', 'S$567.89']]);
    expect(l.readings).toEqual([['Odometer', '51,000 km', '51,412 km', '+412 km'], ['Fuel', '6/8', '4/8', '-2/8']]);
    expect(l.photos.map((p) => p.caption)).toEqual([
      'Photo 1 · Mark 1 · Front door (L) · scratch', 'Photo 2 · Mark 2 · Bonnet · scratch', 'Photo 3 · Walk-around · Front',
    ]);
  });

  it('caps photo evidence and shows EV battery readings', () => {
    const photos = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, markId: null, kind: 'WALKAROUND', angle: null, url: `/uploads/x/${i}.jpg`, takenAt: null }));
    const l = buildSettlementLayout(input({
      photos,
      readings: { out: { odometerKm: 1, energy: 'EV', fuelEighths: null, batteryPct: 90 }, in: { odometerKm: 2, energy: 'EV', fuelEighths: null, batteryPct: 40 } },
    }));
    expect(l.photos).toHaveLength(MAX_PDF_PHOTOS);
    expect(l.readings[1]).toEqual(['Battery', '90%', '40%', '-50%']);
  });
});

describe('M5 #8: photo slots', () => {
  const mark = (i: number) => ({ id: `m${i}`, markId: 'm1', kind: 'MARK', angle: null, url: `/uploads/m/${i}.jpg`, takenAt: null });
  const walk = (i: number) => ({ id: `w${i}`, markId: null, kind: 'WALKAROUND', angle: 'FRONT', url: `/uploads/w/${i}.jpg`, takenAt: null });

  it('reserves walk-around slots: 30 mark + 10 walk-around photos → 16 + 8 within the 24 cap', () => {
    expect([MAX_PDF_MARK_PHOTOS, MAX_PDF_WALKAROUND_PHOTOS, MAX_PDF_PHOTOS]).toEqual([16, 8, 24]);
    const out = selectPdfPhotos([...Array.from({ length: 30 }, (_, i) => mark(i)), ...Array.from({ length: 10 }, (_, i) => walk(i))]);
    expect(out.filter((p) => p.kind === 'WALKAROUND')).toHaveLength(8);
    expect(out.filter((p) => p.kind === 'MARK')).toHaveLength(16);
    const l = buildSettlementLayout(input({ photos: [...Array.from({ length: 30 }, (_, i) => mark(i)), walk(0)] }));
    expect(l.photos.at(-1)!.caption).toContain('Walk-around');
  });

  it('unused slots go to the other kind (few marks → more walk-around, and the reverse)', () => {
    const fewMarks = selectPdfPhotos([mark(0), mark(1), ...Array.from({ length: 30 }, (_, i) => walk(i))]);
    expect([fewMarks.filter((p) => p.kind === 'MARK').length, fewMarks.length]).toEqual([2, 24]);
    const fewWalks = selectPdfPhotos([...Array.from({ length: 30 }, (_, i) => mark(i)), walk(0)]);
    expect([fewWalks.filter((p) => p.kind === 'MARK').length, fewWalks.length]).toEqual([23, 24]);
  });
});

describe('renderSettlementPdf', () => {
  it('renders the statement with photo evidence and page numbers', async () => {
    const img = await jpg();
    const bytes = await renderSettlementPdf(buildSettlementLayout(input()), [img, img, img]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getTitle()).toBe('DMG-2026-00012 Damage Settlement Statement');
    const text = await pdfText(bytes);
    expect(text).toContain('Scratch repair (3 panels)');
    expect(text).toContain('S$411.00');
    expect(text).toContain('Signed by Siti Rahman');
    expect(text).toContain('Page 2 of 2');
    // The multi-panel package never prints a per-panel price.
    expect(text).not.toMatch(/137/);
  });

  it('survives control characters, emoji, missing and broken photos', async () => {
    const img = await jpg();
    const nasty = input({
      customerName: 'Acme\u0000\u0007 🚗 Pte',
      lines: [{ kind: 'MANUAL', label: `Seat 🚗 tear\u001b ${'long '.repeat(80)}`, markIds: [], panelIds: [], amount: 20 }],
    });
    const bytes = await renderSettlementPdf(buildSettlementLayout(nasty), [null, Buffer.from('not an image'), img]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(await pdfText(bytes)).toContain('PHOTO EVIDENCE (1)');
  });

  it('no photos → no evidence page', async () => {
    const bytes = await renderSettlementPdf(buildSettlementLayout(input({ photos: [] })), []);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
