import { fillFromJobFacts } from './jobFill';
import { describe, expect, it } from 'vitest';
import { CLOSE_ACK, OPEN_ACK, SWOP_ACK, VOUCHER_TEMPLATES, getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { BREAKDOWN_NATURES } from '@/lib/vehicleVouchers/breakdownTemplate';
import { voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import type { VehicleVoucherForm, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { safeLine } from '@/server/pdf/houseStyle';
import { PENDING_STAGE_TEXT, renderVoucherPdf, type RenderVoucherOptions } from './pdf';
import { isExecutiveLook } from './pdfExecutive';
import { condition, conditionPair } from './__fixtures__/condition';
import { extractPdfPages, extractPdfShapes } from './__fixtures__/pdfText';

/**
 * Executive look, part 2 (2026-12-14): Vehicle Exchange, Service Breakdown and
 * the old two-section rental voucher print in the same look as the one-leg
 * rental vouchers. Restyle only — everything the house style printed still prints.
 * Made-up data only.
 */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAAH/Hgo1WgAAAABJRU5ErkJggg==',
  'base64',
);

const norm = (text: string): string => safeLine(text).replace(/\s+/g, ' ');
const count = (haystack: string, needle: string): number => haystack.split(norm(needle)).length - 1;

function formFor(voucherType: VehicleVoucherForm['voucherType'], formData: VoucherFormData, slots: string[]): VehicleVoucherForm {
  return {
    id: 120, voucherNo: 'VF-000120', voucherType, status: 'SIGNED', jobId: 'cmxfegg3849k2v7q0001',
    vehicleNumber: 'SNB4821K', company: 'Acme Pte Ltd', formData,
    signatures: slots.map((slotKey) => ({ slotKey, name: 'Tan Ah Kow', url: '/uploads/sig.png', signedAt: '2026-12-09T00:58:00.000Z' })),
    pdfUrl: null, createdByName: 'Ahmad Tan', createdAt: '2026-12-09T00:56:00.000Z', updatedAt: null, signedAt: null,
  };
}

async function pagesOf(form: VehicleVoucherForm, options: RenderVoucherOptions = {}, template = getVoucherTemplate(form.voucherType)): Promise<string[]> {
  const pdf = await renderVoucherPdf(form, template, async () => PNG_1PX, [], {}, options);
  return (await extractPdfPages(pdf)).map((page) => page.replace(/\s+/g, ' '));
}

describe('isExecutiveLook (part 2)', () => {
  it('covers every rental, exchange and breakdown form; Pre-Open keeps the house style', () => {
    for (const template of VOUCHER_TEMPLATES) expect(isExecutiveLook(template), template.id).toBe(true);
    expect(isExecutiveLook(PREOPEN_TEMPLATE)).toBe(false);
  });

  it('follows a trimmed exchange template', () => {
    expect(isExecutiveLook(voucherTemplateOf(getVoucherTemplate('exchange-passenger'), { noReplacement: true }))).toBe(true);
  });
});

it.each([
  ['rental-st-passenger', 'details.agreementNo'],
  ['rental-lt-open-passenger', 'details.agreementNo'],
  ['rental-st-close-commercial', 'details.agreementNo'],
  ['service-breakdown', 'vehicle.agreementNo'],
] as const)('%s prints the agreement once in the summary or a dash when blank', async (id, key) => {
  const pages = await pagesOf(formFor(id, { [key]: 'CCVL2602079' }, []));
  const blank = await pagesOf(formFor(id, {}, []));
  expect(pages[0]).toContain('AGREEMENT NO. CCVL2602079');
  expect(count(pages[0], 'CCVL2602079')).toBe(1);
  expect(blank[0]).toContain('AGREEMENT NO. -');
  expect(pages).toHaveLength(blank.length);
});

describe('Executive two-section rental voucher', () => {
  const DETAILS: VoucherFormData = {
    'details.hirer': 'Tan Ah Kow', 'details.makeModel': 'Toyota Hiace', 'details.vehicleRegNo': 'SNB4821K',
    'open.date': '2026-12-09', 'open.time': '08:56', 'close.date': '2026-12-12', 'close.time': '17:40',
  };

  it('prints the Executive frame with the term (no leg) in the eyebrow', async () => {
    const pages = await pagesOf(formFor('rental-st-passenger', DETAILS, ['open-hirer', 'close-hirer']));
    const [first] = pages;
    expect(first).toContain(norm('SHORT-TERM RENTAL'));
    expect(first).not.toContain(norm('RENTAL · OPEN'));
    expect(first).toContain(norm('Passenger vehicle · Issued 09 Dec 2026, 08:56'));
    for (const piece of ['VEHICLE', 'SNB4821K', 'MAKE / MODEL', 'Toyota Hiace', 'HIRER', 'Tan Ah Kow', 'HANDED OVER', '09 Dec 2026']) {
      expect(first, piece).toContain(piece);
    }
    for (const [i, page] of pages.entries()) expect(page).toContain(norm(`VF-000120 · Page ${i + 1} of ${pages.length}`));
    expect((await pagesOf(formFor('rental-lt-commercial', DETAILS, [])))[0]).toContain(norm('LONG-TERM RENTAL'));
  });

  it('prints both stages in full, each with its own dates, wording and signature', async () => {
    const pages = await pagesOf(formFor('rental-st-passenger', DETAILS, ['open-hirer', 'close-hirer']));
    const text = pages.join(' ');
    for (const piece of ['Open rental', 'Car handed to hirer', 'DATE OUT', 'Close rental', 'Car returned by hirer', 'DATE IN', '12 Dec 2026', '17:40']) {
      expect(text, piece).toContain(piece);
    }
    expect(count(text, OPEN_ACK)).toBe(1);
    expect(count(text, CLOSE_ACK)).toBe(1);
    expect(count(text, 'Hirer / On behalf of the Hirer')).toBe(2);
    // The details are the summary strip: no separate Details block repeats them.
    expect(count(pages[0], 'Toyota Hiace')).toBe(1);
    expect(count(text, 'Details')).toBe(0);
  });

  it('shows the job vehicle in the strip when the form has no registration of its own', async () => {
    const [first] = await pagesOf(formFor('rental-st-passenger', { ...DETAILS, 'details.vehicleRegNo': '' }, ['open-hirer']));
    const plate = first.indexOf('SNB4821K');
    expect(plate).toBeGreaterThan(first.indexOf('VEHICLE'));
    expect(plate).toBeLessThan(first.indexOf('Open rental'));
  });

  it('a pending close is its heading and one line; a close done elsewhere names that voucher', async () => {
    const pending = (await pagesOf(formFor('rental-st-passenger', DETAILS, ['open-hirer']), { pendingSections: new Set(['close']) })).join(' ');
    expect(count(pending, PENDING_STAGE_TEXT)).toBe(1);
    expect(pending).not.toContain(norm(CLOSE_ACK));
    // Only the open stage counts its checklist: a stage not filled in here has no "n of m recorded".
    expect(count(pending, 'recorded')).toBe(1);

    const closed = (await pagesOf(formFor('rental-st-passenger', { ...DETAILS, 'close.closedOn': 'VF-000200' }, ['open-hirer']))).join(' ');
    expect(closed).toContain('Closed on VF-000200');
    expect(closed).not.toContain(norm(PENDING_STAGE_TEXT));
    expect(closed).not.toContain(norm(CLOSE_ACK));
    expect(closed).not.toContain('DATE IN');
    expect(count(closed, 'recorded')).toBe(1);
  });
});

describe('Executive Vehicle Exchange form', () => {
  const DATA: VoucherFormData = {
    'details.companyName': 'Northbay Logistics Pte Ltd', 'details.userName': 'Lim Wei Ming', 'details.agreementNo': 'AGR-20418',
    'details.jobCard': 'JC-77120', 'details.driverContact': '9123 4567', 'details.address': '60 Marine Drive, Singapore 440060',
    'cust-in.model': 'Toyota Hiace', 'cust-in.regNo': 'SNB4821K', 'cust-in.date': '2026-12-09', 'cust-in.time': '08:56',
    'cust-in.cashcard': 'Yes', 'cust-in.items': 'Umbrella, phone holder', 'cust-in.remarks': 'Scratch on rear door.',
    'cust-in.ack': true, 'cust-in.staff': 'Ahmad Tan',
    'repl-out.model': 'Nissan NV200', 'repl-out.regNo': 'SNB1111A', 'repl-out.cashcard': 'No',
  };
  const SLOTS = ['cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer'];

  it('prints the job agreement or the existing dash in its summary cell', async () => {
    const blank = { ...DATA, 'details.agreementNo': '' };
    const filled = fillFromJobFacts(getVoucherTemplate('exchange-passenger'), blank,
      { agreementNo: 'CCVL2602079', hirerName: null, vehicleModel: null });
    const first = async (data: VoucherFormData) => (await pagesOf(formFor('exchange-passenger', data, SLOTS)))[0];
    expect(await first(filled)).toContain('AGREEMENT NO. CCVL2602079');
    expect(await first(blank)).toContain('AGREEMENT NO. -');
  });

  it('prints the Executive frame and the six details once, in the summary strip', async () => {
    const pages = await pagesOf(formFor('exchange-passenger', DATA, SLOTS));
    const [first] = pages;
    const text = pages.join(' ');
    expect(first).toContain(norm('VEHICLE EXCHANGE'));
    expect(first).toContain(norm('Passenger vehicle · Issued 09 Dec 2026, 08:56'));
    for (const label of ['VEHICLE', 'COMPANY', 'AGREEMENT NO.', 'JOB CARD', "USER'S NAME", 'DRIVER / CONTACT', 'ADDRESS']) {
      expect(first, label).toContain(label);
    }
    for (const value of ['Northbay Logistics Pte Ltd', 'Lim Wei Ming', 'AGR-20418', 'JC-77120', '9123 4567']) {
      expect(first, value).toContain(value);
    }
    expect(first).toContain('60 Marine Drive, Singapore 440060');
    // Printed once on page 1 (later pages repeat them only in the continuation line, with their labels).
    expect(count(first, 'AGR-20418')).toBe(1);
    expect(count(first, 'JC-77120')).toBe(1);
    for (const [i, page] of pages.entries()) expect(page).toContain(norm(`VF-000120 · Page ${i + 1} of ${pages.length}`));
    expect(text).not.toContain(norm('(continued)'));
  });

  it('heads each form once and prints every stage: values, the cashcard choice, notes, wording, signature', async () => {
    const pdf = await renderVoucherPdf(formFor('exchange-passenger', DATA, SLOTS), getVoucherTemplate('exchange-passenger'), async () => PNG_1PX);
    const text = (await extractPdfPages(pdf)).join(' ').replace(/\s+/g, ' ');
    expect(count(text, 'FORM 1 · CUSTOMER VEHICLE')).toBe(1);
    expect(count(text, 'FORM 2 · REPLACEMENT VEHICLE')).toBe(1);
    const form1 = text.indexOf(norm('FORM 1 · CUSTOMER VEHICLE'));
    const form2 = text.indexOf(norm('FORM 2 · REPLACEMENT VEHICLE'));
    expect(form1).toBeLessThan(text.indexOf('Check-in'));
    expect(form2).toBeGreaterThan(text.indexOf('Car returned to customer'));
    expect(form2).toBeLessThan(text.indexOf('Replacement handed to customer'));
    for (const piece of [
      'MODEL', 'Toyota Hiace', 'REG NO.', 'DATE IN', '09 Dec 2026', 'TIME IN', '08:56', 'Cashcard',
      'BELONGINGS', 'Umbrella, phone holder', 'REMARKS', 'Scratch on rear door.', 'CHECKED IN BY', 'Ahmad Tan', 'Nissan NV200', 'SNB1111A',
    ]) {
      expect(text, piece).toContain(piece);
    }
    expect(count(text, SWOP_ACK)).toBe(4);
    expect(count(text, 'Customer signature')).toBe(4);
    expect(count(text, 'REMARKS')).toBe(4);

    // On each Cashcard row the chosen answer is the bold one (its pill): Yes for the customer's car, No for the replacement.
    const cashcardRows = (await extractPdfShapes(pdf)).flatMap((page) =>
      page.runs
        .filter((r) => r.text === 'Cashcard')
        .map((label) => page.runs.filter((r) => (r.text === 'Yes' || r.text === 'No') && Math.abs(r.y - label.y) < 3)),
    );
    expect(cashcardRows.map((row) => row.map((r) => `${r.text}${r.bold ? '*' : ''}`).join(' '))).toEqual(['Yes* No', 'Yes No*']);
  });

  it('shows the customer car registration in the strip when the job names no vehicle', async () => {
    const form = { ...formFor('exchange-passenger', { ...DATA, 'cust-in.regNo': 'SKK1234Z' }, SLOTS), vehicleNumber: null };
    const [first] = await pagesOf(form);
    const plate = first.indexOf('SKK1234Z');
    expect(plate).toBeGreaterThan(first.indexOf('VEHICLE'));
    expect(plate).toBeLessThan(first.indexOf('COMPANY'));
    // The stage still prints its own Reg no.
    expect(count(first, 'SKK1234Z')).toBe(2);
  });

  it('prints each stage readings beside its notes', async () => {
    const pdf = await renderVoucherPdf(
      formFor('exchange-passenger', DATA, SLOTS), getVoucherTemplate('exchange-passenger'), async () => PNG_1PX, [],
      { conditions: [condition({ sectionKey: 'cust-in', odometerKm: 48210, energy: 'FUEL', fuelEighths: 6 })] },
    );
    const text = (await extractPdfPages(pdf)).join(' ');
    expect(text).toContain('ODOMETER');
    expect(text).toContain('48,210 km');
  });

  it('draws a stage that runs over a page break on the new page, never back on the old one', async () => {
    const { out } = conditionPair();
    const pdf = await renderVoucherPdf(
      formFor('exchange-passenger', { ...DATA, 'cust-out.items': 'Umbrella', 'cust-out.remarks': 'None.' }, SLOTS),
      getVoucherTemplate('exchange-passenger'), async () => PNG_1PX, ['/uploads/a.jpg'], { conditions: [{ ...out, sectionKey: 'cust-in' }] },
    );
    const pages = await extractPdfShapes(pdf);
    expect(pages.length).toBeGreaterThan(2);
    // Text is drawn top to bottom: once a stage's subtitle is on a page, what that stage draws next on the same page is below it.
    for (const [index, page] of pages.entries()) {
      const heading = page.runs.findIndex((r) => r.text === 'Car returned to customer');
      if (heading < 0) continue;
      // The page number in the continuation header is stamped last, once the page count is known.
      const body = page.runs.slice(heading + 1).filter((r) => !/^Page \d+ of \d+$/.test(r.text));
      for (const run of body) expect(run.y, `page ${index + 1}: ${run.text}`).toBeLessThan(page.runs[heading].y + 1);
    }
    // And no page carries a note label above its own continuation header line.
    for (const [index, page] of pages.slice(1).entries()) {
      const header = page.runs.find((r) => r.text.startsWith('GOLDBELL CAR RENTAL'));
      expect(header, `page ${index + 2}`).toBeDefined();
      for (const run of page.runs) expect(run.y, `page ${index + 2}: ${run.text}`).toBeLessThanOrEqual(header!.y);
    }
  });

  it('a group heading never sits alone at the foot of a page', async () => {
    const pages = await pagesOf(formFor('exchange-passenger', {}, []));
    for (const heading of ['FORM 1 · CUSTOMER VEHICLE', 'FORM 2 · REPLACEMENT VEHICLE']) {
      const page = pages.find((p) => p.includes(norm(heading)));
      expect(page, heading).toBeDefined();
      expect(page!.slice(page!.indexOf(norm(heading)))).toMatch(/(Check-in|Check-out)/);
    }
  });

  it('the Job Photos heading never sits alone at the foot of a page', async () => {
    const template = getVoucherTemplate('exchange-passenger');
    for (let lines = 0; lines <= 30; lines += 1) {
      const remarks = Array.from({ length: lines }, (_, i) => `Line ${i + 1}`).join('\n');
      const form = formFor('exchange-passenger', { ...DATA, 'repl-in.remarks': remarks }, SLOTS);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- a sweep of page fills, one render at a time
      const pages = await extractPdfPages(await renderVoucherPdf(form, template, async () => PNG_1PX, ['/uploads/a.jpg']));
      const page = pages.find((text) => text.includes('Job Photos'));
      expect(page, `${lines} lines`).toBeDefined();
      expect(page, `${lines} lines`).toContain('PHOTO 1');
    }
  });

  it('a job with no replacement prints Form 1 only', async () => {
    const form = formFor('exchange-commercial', DATA, ['cust-in-customer', 'cust-out-customer']);
    const template = voucherTemplateOf(getVoucherTemplate(form.voucherType), { noReplacement: true });
    const text = (await pagesOf(form, {}, template)).join(' ');
    expect(text).toContain(norm('FORM 1 · CUSTOMER VEHICLE'));
    expect(text).not.toContain('FORM 2');
    expect(text).not.toContain('Replacement returned');
    expect(text).toContain(norm('Commercial vehicle · Issued'));
  });
});

describe('Executive Service Breakdown form', () => {
  const DATA: VoucherFormData = {
    'breakdown.activationDate': '2026-11-30', 'breakdown.activationTime': '09:15',
    'breakdown.nature': 'Others', 'breakdown.nature.detail': 'Coolant leak', 'breakdown.details': 'Steam from bonnet on PIE.',
    'breakdown.location': '60 Marine Drive, Singapore 440060',
    'vehicle.vehicleNo': 'GBM4592P', 'vehicle.model': 'OPEL COMBO-E', 'vehicle.mileage': 48210,
    'vehicle.customerName': 'Muhairi Bin Salleh', 'vehicle.contact': '9123 4567',
    'response.arrivedTime': '09:40', 'response.completedTime': '10:30', 'response.actionTaken': 'Swap vehicle',
    'response.actionDetails': 'Replacement delivered on site', 'response.replacementNo': 'SNB1111A', 'response.replacementModel': 'Nissan NV200',
    'signoff.staffName': 'Effendy',
  };
  const form = (): VehicleVoucherForm => formFor('service-breakdown', DATA, ['breakdown-staff', 'breakdown-customer']);

  it('fits one page in the Executive frame with vehicle, customer and activation in the summary strip', async () => {
    const pages = await pagesOf(form());
    expect(pages).toHaveLength(1);
    const [page] = pages;
    expect(page).toContain(norm('SERVICE BREAKDOWN'));
    expect(page).toContain(norm('Issued 09 Dec 2026, 08:56'));
    expect(page).not.toContain('vehicle · Issued');
    for (const piece of [
      'VEHICLE', 'GBM4592P', 'MODEL', 'OPEL COMBO-E', '48,210 km', 'CUSTOMER', 'Muhairi Bin Salleh', '9123 4567', 'ACTIVATED', '30 Nov 2026', '09:15',
    ]) {
      expect(page, piece).toContain(piece);
    }
    expect(page).toContain(norm('VF-000120 · Page 1 of 1'));
  });

  it('does not repeat what the strip shows, and prints the rest of the form in paper order', async () => {
    const [page] = await pagesOf(form());
    for (const once of ['GBM4592P', 'OPEL COMBO-E', 'Muhairi Bin Salleh', '30 Nov 2026']) expect(count(page, once), once).toBe(1);
    expect(page).not.toContain('Customer & vehicle');
    let from = 0;
    for (const piece of [
      'Breakdown', 'Nature of breakdown', 'BREAKDOWN LOCATION', 'BREAKDOWN DETAILS', 'Response', 'ARRIVED ON SITE', 'COMPLETED',
      'Action taken', 'ACTION DETAILS', 'VEHICLE NO. (REPLACEMENT)', 'MAKE & MODEL', 'Sign-off', 'STAFF NAME', 'Done by', 'Acknowledged by',
    ]) {
      const at = page.indexOf(piece, from);
      expect(at, piece).toBeGreaterThanOrEqual(from);
      from = at + piece.length;
    }
    for (const value of [
      '60 Marine Drive, Singapore 440060', 'Steam from bonnet on PIE.', '09:40', '10:30', 'Replacement delivered on site', 'SNB1111A', 'Nissan NV200', 'Effendy',
    ]) {
      expect(page, value).toContain(value);
    }
  });

  it('prints every nature and action with the chosen one bold, and the detail of "Others"', async () => {
    const pdf = await renderVoucherPdf(form(), getVoucherTemplate('service-breakdown'), async () => PNG_1PX);
    const [page] = (await extractPdfPages(pdf)).map((p) => p.replace(/\s+/g, ' '));
    for (const nature of BREAKDOWN_NATURES) expect(page, nature).toContain(norm(nature));
    expect(page).toContain('Please state: Coolant leak');
    const runs = (await extractPdfShapes(pdf)).flatMap((p) => p.runs);
    expect(runs.filter((r) => r.text === 'Others' && r.bold)).toHaveLength(1);
    expect(runs.filter((r) => r.text === 'Swap vehicle' && r.bold)).toHaveLength(1);
    expect(runs.filter((r) => r.text === 'Fixed on site' && r.bold)).toHaveLength(0);
    // No counter for a single choice, and no damage drawing on this form.
    expect(page).not.toContain('recorded');
    expect(page.toLowerCase()).not.toContain('no damage marked');
  });

  it('prints both signatures side by side with name and time, or REQUIRED when unsigned', async () => {
    const pdf = await renderVoucherPdf(form(), getVoucherTemplate('service-breakdown'), async () => PNG_1PX);
    const runs = (await extractPdfShapes(pdf)).flatMap((p) => p.runs);
    const done = runs.find((r) => r.text === 'Done by');
    const acknowledged = runs.find((r) => r.text === 'Acknowledged by');
    expect(done).toBeDefined();
    expect(acknowledged?.y).toBe(done?.y);
    expect(acknowledged!.x).toBeGreaterThan(done!.x + 100);
    expect(runs.filter((r) => r.text === 'Tan Ah Kow')).toHaveLength(2);

    const unsigned = (await pagesOf(formFor('service-breakdown', DATA, []))).join(' ');
    expect(count(unsigned, 'REQUIRED')).toBe(2);
  });

  it('falls back to the job vehicle and prints a blank form without throwing', async () => {
    const [page] = await pagesOf(formFor('service-breakdown', {}, []));
    expect(page).toContain('SNB4821K');
    expect(page).toContain('Acme Pte Ltd');
  });
});
