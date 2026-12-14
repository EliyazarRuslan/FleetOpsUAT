import { describe, expect, it } from 'vitest';
import {
  OPEN_ACK, RENTAL_FOOTNOTES, VOUCHER_TEMPLATES, getVoucherTemplate, withDamageBillingFields,
} from '@/lib/vehicleVouchers/registry';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { RENTAL_LEG_TYPE_IDS } from '@/lib/vehicleVouchers/rentalLegs';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { safeLine } from '@/server/pdf/houseStyle';
import { PENDING_STAGE_TEXT, renderVoucherPdf, type RenderVoucherOptions, type VoucherPdfConditions } from './pdf';
import { EXEC, isExecutiveLook } from './pdfExecutive';
import { conditionPair, condition } from './__fixtures__/condition';
import { closeForm, legForm } from './__fixtures__/rentalLeg';
import { extractPdfPages, extractPdfShapes } from './__fixtures__/pdfText';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAAH/Hgo1WgAAAABJRU5ErkJggg==',
  'base64',
);

const norm = (text: string): string => safeLine(text).replace(/\s+/g, ' ');

async function pagesOf(
  form: VehicleVoucherForm,
  jobPhotoUrls: string[] = [],
  conditions: VoucherPdfConditions = {},
  options: RenderVoucherOptions = {},
): Promise<string[]> {
  const pdf = await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX, jobPhotoUrls, conditions, options);
  return (await extractPdfPages(pdf)).map((page) => page.replace(/\s+/g, ' '));
}

describe('isExecutiveLook', () => {
  it('is true for every rental, exchange and breakdown form; Pre-Open keeps the house style', () => {
    // Part 2 (2026-12-14) added the two-section rentals, Vehicle Exchange and Service Breakdown to the eight one-leg types.
    for (const template of VOUCHER_TEMPLATES) expect(isExecutiveLook(template), template.id).toBe(true);
    expect(RENTAL_LEG_TYPE_IDS).toHaveLength(8);
    expect(isExecutiveLook(PREOPEN_TEMPLATE)).toBe(false);
  });

  it('follows the category, so a leg template with the damage-billing question still uses it', () => {
    expect(isExecutiveLook(withDamageBillingFields(getVoucherTemplate('rental-st-close-passenger'), true))).toBe(true);
  });

  it('exposes the palette as rgb colours', () => {
    expect(EXEC.charcoal).toEqual({ type: 'RGB', red: 0.11, green: 0.11, blue: 0.118 });
    expect(EXEC.goldText).toEqual({ type: 'RGB', red: 0.541, green: 0.353, blue: 0 });
  });
});

describe('Executive Open voucher', () => {
  it('prints the eyebrow, the counter and the Executive footer on one page', async () => {
    const pages = await pagesOf(legForm('rental-st-open-passenger'));
    expect(pages).toHaveLength(1);
    const [page] = pages;
    expect(page).toContain(norm('SHORT-TERM RENTAL · OPEN'));
    expect(page).toContain('VF-000093');
    expect(page).toContain(norm('Passenger vehicle · Issued 09 Dec 2026, 08:56'));
    expect(page).toContain('12 of 12 recorded');
    expect(page).toContain(norm('VF-000093 · Page 1 of 1'));
    expect(page).toContain(norm('GOLDBELL CAR RENTAL PTE LTD · JOB cmxfegg3849k...'));
  });

  it('puts vehicle, make / model, hirer and hand-over in the summary strip', async () => {
    const [page] = await pagesOf(legForm('rental-st-open-passenger'));
    for (const piece of ['VEHICLE', 'SPC9289U', 'MAKE / MODEL', 'Mazda 3', 'HIRER', 'Northbay Logistics Pte Ltd', 'HANDED OVER', '09 Dec 2026', '08:56']) {
      expect(page, piece).toContain(piece);
    }
    expect(page).not.toContain('RETURNED');
  });

  it('counts only the answered checklist rows', async () => {
    const [page] = await pagesOf(legForm('rental-st-open-passenger', { 'open.sd': '', 'open.seat': '' }));
    expect(page).toContain('10 of 12 recorded');
  });

  it('prints every answer, the labelled values, remarks, acknowledgement, signature and footnotes', async () => {
    const [page] = await pagesOf(legForm('rental-st-open-passenger', { 'open.carJackTools': 'No', 'open.carJackTools.detail': 'wrench' }));
    for (const piece of [
      'Remote / key set', 'Qty 1', 'In-car camera', 'Front & rear', 'Missing pieces: wrench',
      'DATE OUT', 'TIME OUT', 'CHECKED OUT BY', 'Ahmad Tan', 'REMARKS', 'Small scuff on rear bumper noted at hand-over.',
      OPEN_ACK, 'Hirer / On behalf of the Hirer', 'Lim Wei Ming', ...RENTAL_FOOTNOTES,
    ]) {
      expect(page, piece).toContain(norm(piece));
    }
  });

  it('draws the chosen answer bold (in its pill) and the others regular', async () => {
    const pdf = await renderVoucherPdf(legForm('rental-st-open-passenger'), getVoucherTemplate('rental-st-open-passenger'), async () => PNG_1PX);
    const runs = (await extractPdfShapes(pdf)).flatMap((page) => page.runs);
    expect(runs.filter((r) => r.text === 'Qty 1' && r.bold)).toHaveLength(1);
    expect(runs.filter((r) => r.text === 'Qty 2' && !r.bold)).toHaveLength(1);
    expect(runs.filter((r) => r.text === 'Missing' && r.bold)).toHaveLength(0);
  });

  it('prints the readings box from the stage condition only when it has readings', async () => {
    const withReadings = (await pagesOf(legForm('rental-st-open-passenger'), [], {
      conditions: [condition({ sectionKey: 'open', odometerKm: 48210, energy: 'FUEL', fuelEighths: 6 })],
    })).join(' ');
    expect(withReadings).toContain('ODOMETER');
    expect(withReadings).toContain('48,210 km');
    expect(withReadings).toContain(norm('FUEL / EV'));

    const ev = (await pagesOf(legForm('rental-st-open-passenger'), [], {
      conditions: [condition({ sectionKey: 'open', odometerKm: 48210, energy: 'EV', fuelEighths: null, batteryPct: 82 })],
    })).join(' ');
    expect(ev).toContain('82%');

    const without = (await pagesOf(legForm('rental-st-open-passenger'))).join(' ');
    expect(without).not.toContain('ODOMETER');
  });

  it('prints a pending stage as its heading and one line', async () => {
    const pages = await pagesOf(legForm('rental-st-open-passenger', {}, { signed: false }), [], {}, { pendingSections: new Set(['open']) });
    const text = pages.join(' ');
    expect(text).toContain(norm(PENDING_STAGE_TEXT));
    expect(text).not.toContain(norm(OPEN_ACK));
  });
});

describe('Executive Close voucher', () => {
  it('names the Open voucher it follows under the strip', async () => {
    const [page] = await pagesOf(closeForm('VF-000093'));
    expect(page).toContain(norm('SHORT-TERM RENTAL · CLOSE'));
    expect(page).toContain('RETURNED');
    expect(page).toContain('Follows open voucher VF-000093');
    expect(page).toContain('DATE IN');
  });

  it('prints the stored text when there is no Open voucher', async () => {
    const [page] = await pagesOf(closeForm('No open voucher on record'));
    expect(page).toContain('No open voucher on record');
    expect(page).not.toContain('Follows open voucher');
  });

  it('prints the no-Open line when the link is blank', async () => {
    const [page] = await pagesOf(closeForm(''));
    expect(page).toContain('No open voucher on record');
  });
});

describe('Executive content parity (condition block + photos)', () => {
  const { out } = conditionPair();
  const photos = ['/uploads/a.jpg', '/uploads/b.jpg', '/uploads/c.jpg'];

  it('still prints the full condition block and the photo sheet, with the Executive frame on later pages', async () => {
    const pages = await pagesOf(legForm('rental-st-open-passenger'), photos, { conditions: [{ ...out, sectionKey: 'open' }] }, {
      labelledPhotos: [{ url: '/uploads/dash.jpg', caption: 'CUSTOMER VEHICLE DASHBOARD (START)' }],
    });
    expect(pages.length).toBeGreaterThan(1);
    const text = pages.join(' ');
    const low = text.toLowerCase();
    expect(low).toContain('vehicle condition - check-out');
    expect(text).toContain('New - major');
    expect(text).toContain('Hail dent');
    expect(text).toContain('MARK 3');
    expect(low).toContain('job photos');
    for (const caption of ['CUSTOMER VEHICLE DASHBOARD (START)', 'PHOTO 1', 'PHOTO 2', 'PHOTO 3']) expect(text, caption).toContain(caption);
    for (const [i, page] of pages.entries()) {
      expect(page, `page ${i + 1}`).toContain(norm(`VF-000093 · Page ${i + 1} of ${pages.length}`));
    }
    for (const [i, page] of pages.slice(1).entries()) {
      expect(page, `page ${i + 2}`).toContain(norm('GOLDBELL CAR RENTAL · VF-000093'));
      expect(page, `page ${i + 2}`).toContain(norm('Hirer: Northbay Logistics Pte Ltd'));
    }
  });
});

describe('Executive summary strip never cuts a value (fix round 1)', () => {
  const LONG_HIRER = 'Northbay Logistics International Holdings Pte Ltd';
  const LONG_MODEL = 'Mercedes-Benz Sprinter 316 CDI 3.5t High Roof Long Wheelbase Panel Van Automatic';

  it('prints a long hirer and a long make / model in full', async () => {
    const pdf = await renderVoucherPdf(
      legForm('rental-st-open-passenger', { 'details.hirer': LONG_HIRER, 'details.makeModel': LONG_MODEL }),
      getVoucherTemplate('rental-st-open-passenger'), async () => PNG_1PX,
    );
    const [page1] = await extractPdfShapes(pdf);
    const runs = page1.runs.map((r) => r.text);
    // Each value is drawn line by line; joined back it reads in full, never with an ellipsis.
    const strip = runs.join(' ');
    expect(strip).toContain(LONG_HIRER);
    expect(strip).toContain(LONG_MODEL);
    expect(runs.some((r) => r.endsWith('...') && !r.startsWith('GOLDBELL'))).toBe(false);
  });
});

describe('Executive pill (ruling R10: mockup A, no underline)', () => {
  it('draws no rule under a chosen flagged answer', async () => {
    const pdf = await renderVoucherPdf(
      legForm('rental-st-open-passenger', { 'open.digitalCard': 'No', 'open.carJackTools': 'No', 'open.carJackTools.detail': 'wrench' }),
      getVoucherTemplate('rental-st-open-passenger'), async () => PNG_1PX,
    );
    const [page1] = await extractPdfShapes(pdf);
    const chosenNo = page1.runs.filter((r) => r.text === 'No' && r.bold);
    expect(chosenNo).toHaveLength(2);
    for (const run of chosenNo) {
      const under = page1.strokes.some((s) => s.y1 === s.y2 && run.y - s.y1 > 0 && run.y - s.y1 < 4 && s.x1 >= run.x - 0.01 && s.x1 < run.x + 20);
      expect(under).toBe(false);
    }
  });
});
