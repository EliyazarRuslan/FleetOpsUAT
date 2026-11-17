import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { embedHouseFonts, PAGE_H, PAGE_W } from '@/server/pdf/houseStyle';
import { renderConditionBlock, wrapText, type BlockCtx } from './conditionBlock';
import { buildConditionModel } from './conditionModel';
import { renderVoucherPdf } from './pdf';
import { condition, conditionPair, mark } from './__fixtures__/condition';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAAH/Hgo1WgAAAABJRU5ErkJggg==',
  'base64',
);

async function blockCtx(startY = PAGE_H - 60) {
  const doc = await PDFDocument.create();
  const fonts = await embedHouseFonts(doc);
  const ctx: BlockCtx = { doc, page: doc.addPage([PAGE_W, PAGE_H]), y: startY, fonts };
  const ensureSpace = vi.fn((needed: number) => {
    if (ctx.y - needed < 90) {
      ctx.page = doc.addPage([PAGE_W, PAGE_H]);
      ctx.y = PAGE_H - 60;
    }
  });
  return { doc, ctx, ensureSpace };
}

describe('renderConditionBlock — paging', () => {
  it('keeps the title with the first diagram row', async () => {
    const { ctx, ensureSpace } = await blockCtx();
    renderConditionBlock(ctx, buildConditionModel(condition(), null), { ensureSpace, images: new Map() });
    expect(ensureSpace.mock.calls[0][0]).toBeGreaterThan(150);
  });

  it('breaks to a new page when the block starts near the bottom', async () => {
    const { doc, ctx, ensureSpace } = await blockCtx(150);
    const { out, inn } = conditionPair();
    renderConditionBlock(ctx, buildConditionModel(inn, out), { ensureSpace, images: new Map() });
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(ctx.y).toBeGreaterThan(90);
  });

  it('pages a long mark table (header repeated) and never draws below the bottom limit', async () => {
    const { doc, ctx, ensureSpace } = await blockCtx();
    const marks = Array.from({ length: 60 }, (_, i) => mark(`m${i}`, { note: 'Long note '.repeat(12) }));
    renderConditionBlock(ctx, buildConditionModel(condition({ marks }), null), { ensureSpace, images: new Map() });
    expect(doc.getPageCount()).toBeGreaterThan(3);
    for (const [needed] of ensureSpace.mock.calls) expect(needed).toBeLessThan(PAGE_H - 150);
  });
});

describe('wrapText', () => {
  it('wraps words and splits an over-long word; strips control chars', async () => {
    const { ctx } = await blockCtx();
    const lines = wrapText(`a\u0007b ${'x'.repeat(200)}`, ctx.fonts.regular, 7.5, 100);
    expect(lines[0]).toBe('a b');
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(ctx.fonts.regular.widthOfTextAtSize(l, 7.5)).toBeLessThanOrEqual(100);
  });
});

const template: VoucherTemplate = {
  id: 'rental-st-passenger', title: 'Voucher', shortTitle: 'V', category: 'RENTAL', vehicleClass: null,
  legs: 'sequential', footnotes: [], screenFootnotes: [],
  sections: [
    { key: 'checkOut', title: 'Check-out', fields: [{ key: 'a', label: 'A', kind: 'text' }], signatures: [] },
    { key: 'checkIn', title: 'Check-in', fields: [{ key: 'a', label: 'A', kind: 'text' }], signatures: [] },
  ],
};
const form: VehicleVoucherForm = {
  id: 7, voucherNo: 'VF-7', voucherType: 'rental-st-passenger', status: 'DRAFT', jobId: null, vehicleNumber: 'SNB4821K',
  company: null, formData: {}, signatures: [], pdfUrl: null, createdByName: null, createdAt: '2026-10-20T05:00:00.000Z', updatedAt: null, signedAt: null,
};

describe('renderVoucherPdf with conditions', () => {
  it('adds the block (and its photos) only for sections with a condition', async () => {
    const { out, inn } = conditionPair();
    const loads: string[] = [];
    const loader = async (url: string) => { loads.push(url); return PNG_1PX; };
    const plain = await renderVoucherPdf(form, template, loader, []);
    expect(loads).toEqual([]);
    const withBoth = await renderVoucherPdf(form, template, loader, [], { conditions: [out, inn] });
    expect(withBoth.length).toBeGreaterThan(plain.length);
    expect(new Set(loads).size).toBe(6); // 2 check-out + 4 check-in photos
    expect(loads.every((u) => !u.includes('.orig.'))).toBe(true);
    const pages = (await PDFDocument.load(withBoth)).getPageCount();
    expect(pages).toBeGreaterThan((await PDFDocument.load(plain)).getPageCount());
  });

  it('survives photos that cannot be loaded', async () => {
    const { out } = conditionPair();
    const pdf = await renderVoucherPdf(form, template, async () => null, [], { conditions: [out] });
    expect(pdf.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });
});
