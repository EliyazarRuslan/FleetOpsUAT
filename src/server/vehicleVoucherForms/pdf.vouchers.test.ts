import { describe, expect, it } from 'vitest';
import {
  CLOSE_ACK, OPEN_ACK, RENTAL_FOOTNOTES, SWOP_ACK, FOOTNOTE_FAIR_WEAR, getVoucherTemplate,
} from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { safeLine } from '@/server/pdf/houseStyle';
import {
  DRAFT_WATERMARK, PENDING_STAGE_TEXT, renderVoucherPdf, type RenderVoucherOptions, type VoucherPdfConditions,
} from './pdf';
import { voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import { IN_ID, OUT_ID, condition } from './__fixtures__/condition';
import { extractPdfPages, extractPdfShapes, extractPdfText, type PdfStroke, type PdfTextRun } from './__fixtures__/pdfText';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAAH/Hgo1WgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * What the renderer prints for `text`: only the font-safe mapping (safeLine) and
 * collapsed line breaks. Case is kept, so legal text is compared exactly.
 */
const norm = (text: string): string => safeLine(text).replace(/\s+/g, ' ');
/** For labels and section titles, which the renderer upper-cases. */
const lowered = (text: string): string => norm(text).toLowerCase();
const count = (haystack: string, needle: string): number => haystack.split(norm(needle)).length - 1;

function formFor(voucherType: VehicleVoucherForm['voucherType'], formData: VoucherFormData, slots: string[]): VehicleVoucherForm {
  return {
    id: 9, voucherNo: 'VF-000009', voucherType, status: 'SIGNED', jobId: 'JOB-9',
    vehicleNumber: 'SNB4821K', company: 'Acme Pte Ltd', formData,
    signatures: slots.map((slotKey) => ({
      slotKey, name: 'Tan Ah Kow', url: '/uploads/sig.png', signedAt: '2026-10-20T06:00:00.000Z',
    })),
    pdfUrl: null, createdByName: 'CCR Tan', createdAt: '2026-10-20T05:00:00.000Z', updatedAt: null, signedAt: null,
  };
}

const render = async (form: VehicleVoucherForm): Promise<string> =>
  extractPdfText(await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX));

describe('rental voucher PDF', () => {
  const rental = (extra: VoucherFormData = {}): VehicleVoucherForm =>
    formFor('rental-st-passenger', { 'details.hirer': 'Tan Ah Kow', ...extra }, ['open-hirer', 'close-hirer']);

  it('prints title, stages, legal paragraphs and footnotes in order', async () => {
    const text = await render(rental());
    const low = text.toLowerCase();
    // [needle, caseSensitive]: legal text and drawn-as-is titles exact; upper-cased labels lowered.
    // Executive look (2026-12-14): the term is the eyebrow and the class its own line, in place of the long title.
    const order: [string, boolean][] = [
      ['SHORT-TERM RENTAL', true], ['Passenger vehicle', true], ['Hirer', false], ['Open rental', false],
      ['Car handed to hirer', true], ['Remote / key set', false], [OPEN_ACK, true],
      ['Close rental', false], ['Car returned by hirer', true], [CLOSE_ACK, true],
      ...RENTAL_FOOTNOTES.map((f): [string, boolean] => [f, true]),
    ];
    let from = 0;
    for (const [piece, exact] of order) {
      const at = exact ? text.indexOf(norm(piece), from) : low.indexOf(lowered(piece), from);
      expect(at, piece).toBeGreaterThanOrEqual(from);
      from = at + piece.length;
    }
    expect(count(text, OPEN_ACK)).toBe(1);
    expect(count(text, CLOSE_ACK)).toBe(1);
    for (const note of RENTAL_FOOTNOTES) expect(count(text, note), note).toBe(1);
    expect(text).not.toContain(norm('Accessories as listed above. Used with the rental agreement terms and conditions.'));
  });

  it('prints a flagged answer with its detail', async () => {
    const text = (await render(rental({ 'open.carJackTools': 'No', 'open.carJackTools.detail': 'wrench' }))).toLowerCase();
    expect(text).toContain('missing pieces: wrench');
  });

  it('drops a stale detail once the answer is no longer flagged', async () => {
    const text = (await render(rental({ 'open.carJackTools': 'Yes', 'open.carJackTools.detail': 'wrench' }))).toLowerCase();
    // "wrench" is also part of the row label, so look for the detail itself.
    expect(text).not.toContain('missing pieces');
    expect(text).not.toContain('- wrench');
  });

  it('prints a flagged answer without an empty detail label when the detail is blank', async () => {
    for (const blank of [undefined, '', '   ']) {
      const extra: VoucherFormData = { 'open.carJackTools': 'No' };
      if (blank !== undefined) extra['open.carJackTools.detail'] = blank;
      const text = (await render(rental(extra))).toLowerCase();
      expect(text).not.toContain('missing pieces');
    }
  });

  it('prints the Warning Lights detail whenever present (legacy always-show)', async () => {
    const base = getVoucherTemplate('rental-st-passenger');
    const template = {
      ...base,
      sections: base.sections.map((s) => s.key === 'close'
        ? { ...s, fields: [...s.fields, {
            key: 'warningLights', label: 'Warning Lights on Dashboard', kind: 'selectDetail' as const,
            options: ['NONE', 'ON'], detailLabel: 'Which lights',
          }] }
        : s),
    };
    const form = rental({ 'close.warningLights': 'ON', 'close.warningLights.detail': 'oil' });
    const pdf = await renderVoucherPdf(form, template, async () => PNG_1PX);
    expect(await extractPdfText(pdf)).toContain('Which lights: oil');
    // Chosen "ON" is bold (every chosen answer is) and, with no `flagged`, never underlined.
    const { runs, strokes } = (await extractPdfShapes(pdf)).reduce(
      (all, page) => ({ runs: [...all.runs, ...page.runs], strokes: [...all.strokes, ...page.strokes] }),
      { runs: [] as PdfTextRun[], strokes: [] as PdfStroke[] },
    );
    const on = runs.find((r) => r.text === 'ON');
    expect(on?.bold).toBe(true);
    expect(strokes.some((s) => underlines(s, on!))).toBe(false);
  });

  it('draws every chosen answer bold in its pill, and underlines none (Executive ruling R10)', async () => {
    const pdf = await renderVoucherPdf(
      rental({ 'open.spareTyre': 'Yes', 'open.carJackTools': 'No', 'open.carJackTools.detail': 'wrench' }),
      getVoucherTemplate('rental-st-passenger'), async () => PNG_1PX,
    );
    const pages = await extractPdfShapes(pdf);
    const runs = pages.flatMap((p) => p.runs);
    const strokes = pages.flatMap((p) => p.strokes);
    const underlined = (r: PdfTextRun): boolean => strokes.some((s) => underlines(s, r));

    const boldYes = runs.filter((r) => r.text === 'Yes' && r.bold);
    const boldNo = runs.filter((r) => r.text === 'No' && r.bold);
    expect(boldYes).toHaveLength(1);
    expect(boldNo).toHaveLength(1);
    expect(underlined(boldYes[0])).toBe(false);
    expect(underlined(boldNo[0])).toBe(false);
    // Unchosen options are neither bold nor underlined; the detail is not underlined.
    const plain = runs.filter((r) => (r.text === 'Yes' || r.text === 'No') && !r.bold);
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.some(underlined)).toBe(false);
    expect(runs.filter((r) => r.text === 'wrench' && r.bold)).toHaveLength(0);
    const detail = runs.filter((r) => r.text === 'wrench');
    expect(detail.some(underlined)).toBe(false);
  });
});

/** True when `s` is a short horizontal rule just under the baseline of `run`, starting at its x. */
function underlines(s: PdfStroke, run: PdfTextRun): boolean {
  return Math.abs(s.x1 - run.x) < 0.01 && s.x2 > s.x1 && s.y1 === s.y2 && run.y - s.y1 > 0 && run.y - s.y1 < 4;
}

/** The exchange group headings as the Executive look prints them. */
const FORM_1 = 'FORM 1 · CUSTOMER VEHICLE';
const FORM_2 = 'FORM 2 · REPLACEMENT VEHICLE';

describe('exchange voucher PDF', () => {
  it('groups the four stages, prints the swop paragraph per stage and the fair-wear note once', async () => {
    const form = formFor('exchange-passenger', {}, ['cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer']);
    const pdf = await renderVoucherPdf(form, getVoucherTemplate('exchange-passenger'), async () => PNG_1PX);
    const text = (await extractPdfPages(pdf)).join(' ').replace(/\s+/g, ' ');
    const low = text.toLowerCase();

    // Executive look: the group headings print in capitals.
    expect(count(text, FORM_1)).toBe(1);
    expect(count(text, FORM_2)).toBe(1);
    const form1 = text.indexOf(norm(FORM_1));
    const form2 = text.indexOf(norm(FORM_2));
    expect(form1).toBeLessThan(low.indexOf('check-in'));
    const firstOut = low.indexOf('check-out');
    expect(form2).toBeGreaterThan(firstOut);
    expect(form2).toBeLessThan(low.indexOf('check-out', firstOut + 1));
    // Each signed stage prints its signer and when; none is left asking for a signature.
    expect(count(text, 'Customer signature')).toBe(4);
    expect(count(text, 'Tan Ah Kow')).toBe(4);
    expect(text).not.toContain('REQUIRED');
    expect(count(text, SWOP_ACK)).toBe(4);
    expect(count(text, FOOTNOTE_FAIR_WEAR)).toBe(1);
  });

  it('never leaves a group heading alone at the foot of a page', async () => {
    const form = formFor('exchange-passenger', {}, []);
    const pdf = await renderVoucherPdf(form, getVoucherTemplate('exchange-passenger'), async () => null);
    const pages = (await extractPdfPages(pdf)).map((p) => p.replace(/\s+/g, ' '));
    for (const heading of [FORM_1, FORM_2]) {
      const page = pages.find((p) => p.includes(norm(heading)));
      expect(page, heading).toBeDefined();
      const after = page!.slice(page!.indexOf(norm(heading))).toLowerCase();
      expect(after).toMatch(/(check-in|check-out)/);
    }
  });
});

describe('details strip on every page after the first (spec §2 / §7)', () => {
  const LT_DETAILS: VoucherFormData = {
    'details.hirer': 'Tan Ah Kow', 'details.makeModel': 'Toyota Hiace', 'details.vehicleRegNo': 'SNB4821K',
  };
  const pagesOf = async (form: VehicleVoucherForm) =>
    (await extractPdfPages(await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX))).map((p) => p.replace(/\s+/g, ' '));
  const STRIP = norm('Hirer: Tan Ah Kow · Make / model: Toyota Hiace · Vehicle reg no.: SNB4821K');

  it('prints the filled details in template order on every continuation page, never on page 1', async () => {
    const pages = await pagesOf(formFor('rental-lt-commercial', LT_DETAILS, ['open-hirer', 'close-hirer']));
    expect(pages.length).toBeGreaterThan(2);
    expect(pages[0]).not.toContain(STRIP);
    for (const [i, page] of pages.slice(1).entries()) expect(page, `page ${i + 2}`).toContain(STRIP);
  });

  it('skips blank values; prints nothing when every detail is blank', async () => {
    const some = await pagesOf(formFor('rental-lt-commercial', { 'details.hirer': 'Tan Ah Kow', 'details.makeModel': '  ', 'details.vehicleRegNo': 'SNB4821K' }, []));
    expect(some[1]).toContain(norm('Hirer: Tan Ah Kow · Vehicle reg no.: SNB4821K'));
    expect(some[1]).not.toContain('Make / model:');
    const none = await pagesOf(formFor('rental-lt-commercial', {}, []));
    for (const page of none.slice(1)) expect(page).not.toMatch(/Hirer:|Vehicle reg no\.:/);
  });

  it('exchange: Company first, and a value too long for the line is cut with an ellipsis', async () => {
    const long = 'Acme Logistics International Holdings Private Limited (Singapore Branch, Tuas South Depot)';
    const pdf = await renderVoucherPdf(
      formFor('exchange-passenger', { 'details.companyName': long, 'details.address': '1 Tuas South Avenue 5, Singapore 637690' }, []),
      getVoucherTemplate('exchange-passenger'), async () => PNG_1PX,
    );
    const shapes = await extractPdfShapes(pdf);
    expect(shapes.length).toBeGreaterThan(1);
    const strip = shapes[1].runs.find((r) => r.text.startsWith('Company: '));
    expect(strip?.text.startsWith(`Company: ${long.slice(0, 20)}`)).toBe(true);
    expect(strip?.text.endsWith('...')).toBe(true);
    expect(strip?.text).not.toContain('637690');
  });
});

describe('pending stages and draft watermark', () => {
  const pdfOf = (form: VehicleVoucherForm, options?: RenderVoucherOptions, conditions: VoucherPdfConditions = {}): Promise<Buffer> =>
    renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX, [], conditions, options);
  const flat = (pages: string[]): string => pages.join(' ').replace(/\s+/g, ' ');
  const PENDING = norm(PENDING_STAGE_TEXT);
  const rentalOpenSigned = (): VehicleVoucherForm =>
    formFor('rental-st-passenger', { 'details.hirer': 'Tan Ah Kow' }, ['open-hirer']);

  it('rental: a pending close prints one line under its heading and nothing else of that stage', async () => {
    const text = flat(await extractPdfPages(await pdfOf(rentalOpenSigned(), { pendingSections: new Set(['close']) })));
    const low = text.toLowerCase();
    expect(low).toContain('remote / key set');
    expect(count(text, OPEN_ACK)).toBe(1);
    expect(text).not.toContain(norm(CLOSE_ACK));
    expect(count(text, PENDING_STAGE_TEXT)).toBe(1);
    const closeBar = low.indexOf('close rental');
    expect(closeBar).toBeGreaterThan(low.indexOf('remote / key set'));
    expect(low.indexOf(PENDING.toLowerCase(), closeBar)).toBeGreaterThan(closeBar);
    // Nothing from the Close stage between its heading and the pending line, and no second key-set row.
    // Heading title and its subtitle, then straight to the pending line.
    expect(low.slice(closeBar, low.indexOf(PENDING.toLowerCase(), closeBar)).trim()).toBe('close rental car returned by hirer');
    expect(low.split('remote / key set').length - 1).toBe(1);
    // One signature panel (the open stage, signed); the pending stage draws none.
    const runs = (await extractPdfShapes(await pdfOf(rentalOpenSigned(), { pendingSections: new Set(['close']) }))).flatMap((p) => p.runs);
    expect(runs.filter((r) => r.text === 'Hirer / On behalf of the Hirer')).toHaveLength(1);
    expect(runs.filter((r) => r.text === 'REQUIRED' || r.text === 'NOT SIGNED')).toHaveLength(0);
  });

  it('exchange: three pending stages, both group headings once, one swop paragraph', async () => {
    const form = formFor('exchange-passenger', {}, ['repl-out-customer']);
    const text = flat(await extractPdfPages(await pdfOf(form, { pendingSections: new Set(['cust-in', 'cust-out', 'repl-in']) })));
    expect(count(text, FORM_1)).toBe(1);
    expect(count(text, FORM_2)).toBe(1);
    expect(count(text, PENDING_STAGE_TEXT)).toBe(3);
    expect(count(text, SWOP_ACK)).toBe(1);
  });

  it('details is never pending', async () => {
    const form = rentalOpenSigned();
    const text = flat(await extractPdfPages(await pdfOf(form, { pendingSections: new Set(['details', 'close']) })));
    expect(text.toLowerCase()).toContain('tan ah kow');
    expect(count(text, PENDING_STAGE_TEXT)).toBe(1);
  });

  it('does not render the condition block of a pending stage', async () => {
    const form = rentalOpenSigned();
    const conditions: VoucherPdfConditions = { conditions: [condition({ id: OUT_ID, sectionKey: 'open' }), condition({ id: IN_ID, sectionKey: 'close' })] };
    const withPending = flat(await extractPdfPages(await pdfOf(form, { pendingSections: new Set(['close']) }, conditions)));
    const allSigned = flat(await extractPdfPages(await pdfOf(form, undefined, conditions)));
    const heading = norm('Vehicle condition').toLowerCase();
    expect(allSigned.toLowerCase().split(heading).length - 1).toBe(2);
    expect(withPending.toLowerCase().split(heading).length - 1).toBe(1);
  });

  it('prints the draft watermark on every page of a 3+ page voucher, and only when asked', async () => {
    const form = formFor('rental-lt-commercial', {}, ['open-hirer', 'close-hirer']);
    const pages = await extractPdfPages(await pdfOf(form, { watermark: DRAFT_WATERMARK }));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const [i, page] of pages.entries()) expect(page, `page ${i + 1}`).toContain(safeLine(DRAFT_WATERMARK));
    const plain = await extractPdfPages(await pdfOf(form));
    for (const page of plain) expect(page).not.toContain('NOT SIGNED');
  });

  it('a watermark with nothing pending prints every stage in full', async () => {
    const form = formFor('rental-st-passenger', {}, ['open-hirer', 'close-hirer']);
    const text = flat(await extractPdfPages(await pdfOf(form, { watermark: DRAFT_WATERMARK })));
    expect(count(text, OPEN_ACK)).toBe(1);
    expect(count(text, CLOSE_ACK)).toBe(1);
    expect(text).not.toContain(PENDING);
  });
});

describe('simplified forms (2026-11-17)', () => {
  const boldRuns = async (form: VehicleVoucherForm): Promise<string[]> => {
    const pages = await extractPdfShapes(await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX));
    return pages.flatMap((p) => p.runs).filter((r) => r.bold).map((r) => r.text);
  };

  it('D: each rental stage prints one Remarks box, and an old draft’s two boxes print joined in it', async () => {
    const text = await render(formFor('rental-st-passenger', {
      'open.exteriorRemarks': 'Dent on bonnet', 'open.interiorRemarks': 'Seat stain', 'close.remarks': 'All good',
    }, ['open-hirer', 'close-hirer']));
    const low = text.toLowerCase();
    expect(low.split('remarks').length - 1).toBe(2);
    expect(low).not.toContain('exterior remarks');
    expect(low).not.toContain('interior remarks');
    expect(text).toContain(norm('Exterior: Dent on bonnet / Interior: Seat stain'));
    expect(text).toContain('All good');
  });

  it('E: long-term passenger prints no cargo rows; long-term commercial still does', async () => {
    const passenger = (await render(formFor('rental-lt-passenger', {}, []))).toLowerCase();
    const commercial = (await render(formFor('rental-lt-commercial', {}, []))).toLowerCase();
    for (const label of ['rear cargo board', 'left cargo side panel', 'right cargo side panel']) {
      expect(passenger, label).not.toContain(label);
      expect(commercial.split(label).length - 1, label).toBe(2);
    }
  });

  it('G: an old cashcard Y prints Yes chosen; Belongings on every exchange stage', async () => {
    const form = formFor('exchange-passenger', { 'cust-in.cashcard': 'Y', 'repl-out.cashcard': 'N' }, []);
    const bold = await boldRuns(form);
    expect(bold).toContain('Yes');
    expect(bold).toContain('No');
    expect(bold).not.toContain('Y');
    const low = (await render(form)).toLowerCase();
    expect(low.split('belongings').length - 1).toBeGreaterThanOrEqual(4);
    expect(low).not.toContain('other belongings');
  });

  it('G: an old sensor Yes / No prints OK / Not fitted chosen', async () => {
    const bold = await boldRuns(formFor('rental-lt-commercial', { 'open.fsens': 'Yes', 'open.rsens': 'No' }, []));
    expect(bold).toContain('OK');
    expect(bold.join(' ')).toContain('Not fitted'); // drawn word by word
    expect(bold).not.toContain('Yes');
  });

  it('A: every one of the six forms still names its form and vehicle class', async () => {
    // Executive look: the form is the masthead eyebrow, the class the line under the voucher number.
    const heads = {
      'rental-st-passenger': ['SHORT-TERM RENTAL', 'Passenger vehicle'], 'rental-st-commercial': ['SHORT-TERM RENTAL', 'Commercial vehicle'],
      'rental-lt-passenger': ['LONG-TERM RENTAL', 'Passenger vehicle'], 'rental-lt-commercial': ['LONG-TERM RENTAL', 'Commercial vehicle'],
      'exchange-passenger': ['VEHICLE EXCHANGE', 'Passenger vehicle'], 'exchange-commercial': ['VEHICLE EXCHANGE', 'Commercial vehicle'],
    } as const;
    for (const [id, [eyebrow, vehicleClass]] of Object.entries(heads)) {
      const text = await render(formFor(id as VehicleVoucherForm['voucherType'], {}, []));
      expect(text, id).toContain(eyebrow);
      expect(text, id).toContain(norm(`${vehicleClass} · Issued`));
    }
  });
});

describe('photo block captions', () => {
  const form = formFor('exchange-passenger', {}, []);
  const photoText = async (jobUrls: string[], options: RenderVoucherOptions) =>
    (await extractPdfText(await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX, jobUrls, {}, options)))
      .replace(/\s+/g, ' ');

  it('prints the replacement dashboard photo first under its own caption, then the job photos as PHOTO n', async () => {
    const text = await photoText(['/uploads/a.jpg', '/uploads/b.jpg'], {
      labelledPhotos: [{ url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' }],
    });
    const dash = text.indexOf('REPLACEMENT VEHICLE DASHBOARD');
    expect(dash).toBeGreaterThan(-1);
    expect(dash).toBeLessThan(text.indexOf('PHOTO 1'));
    expect(text.indexOf('PHOTO 1')).toBeLessThan(text.indexOf('PHOTO 2'));
    expect(text).not.toContain('PHOTO 3');
  });

  it('a dashboard photo also in the job list prints once, under the dashboard caption', async () => {
    const text = await photoText(['/uploads/dash.jpg', '/uploads/b.jpg'], {
      labelledPhotos: [{ url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' }],
    });
    expect(count(text, 'REPLACEMENT VEHICLE DASHBOARD')).toBe(1);
    expect(text).toContain('PHOTO 1');
    expect(text).not.toContain('PHOTO 2');
    expect(text).not.toContain('more photo');
  });

  it('a WebP job photo prints (re-encoded to JPEG) instead of being dropped', async () => {
    const sharp = (await import('sharp')).default;
    const webp = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 120, b: 40 } } })
      .webp()
      .toBuffer();
    const pdf = await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => webp, [], {}, {
      labelledPhotos: [{ url: '/uploads/c1.webp', caption: 'CUSTOMER VEHICLE 1' }],
    });
    const text = (await extractPdfText(pdf)).replace(/\s+/g, ' ');
    expect(text).toContain('CUSTOMER VEHICLE 1');
    expect(text).not.toContain('more photo');
  });

  it('prints the photo block for a dashboard photo alone', async () => {
    const text = await photoText([], {
      labelledPhotos: [{ url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' }],
    });
    expect(text.toLowerCase()).toContain('job photos');
    expect(text).toContain('REPLACEMENT VEHICLE DASHBOARD');
  });
});

describe('exchange whose job has no replacement vehicle', () => {
  it('prints Form 1 and the photos, no Form 2 and nothing pending', async () => {
    const form = formFor('exchange-commercial', {}, ['cust-in-customer', 'cust-out-customer']);
    const template = voucherTemplateOf(getVoucherTemplate(form.voucherType), { noReplacement: true });
    const text = (await extractPdfText(await renderVoucherPdf(form, template, async () => PNG_1PX))).replace(/\s+/g, ' ');
    expect(text).toContain(norm(FORM_1));
    expect(text).not.toContain('FORM 2');
    expect(text.toLowerCase()).not.toContain('form 2');
    expect(text.toLowerCase()).not.toContain('replacement returned');
    expect(text).not.toContain(norm(PENDING_STAGE_TEXT));
  });
});

describe('Service Breakdown Form PDF', () => {
  const filled: VoucherFormData = {
    'breakdown.activationDate': '2026-11-30', 'breakdown.activationTime': '09:15',
    'breakdown.nature': 'Tyre punctured', 'breakdown.location': '60 Marine Drive',
    'vehicle.vehicleNo': 'GBM4592P', 'vehicle.model': 'OPEL COMBO-E', 'vehicle.mileage': 48210,
    'vehicle.customerName': 'Muhairi', 'response.arrivedTime': '09:40', 'response.completedTime': '10:30',
    'response.actionTaken': 'Fixed on site', 'signoff.staffName': 'Effendy',
  };

  it('prints the form in paper order with both signatures and no damage drawing', async () => {
    const text = await render(formFor('service-breakdown', filled, ['breakdown-staff', 'breakdown-customer']));
    const low = text.toLowerCase();
    let from = 0;
    // Executive look: the customer and vehicle are the summary strip under the masthead, then the form's own order.
    for (const piece of ['SERVICE BREAKDOWN', 'GBM4592P', 'OPEL COMBO-E', 'Muhairi', 'breakdown', 'nature of breakdown', 'response', 'sign-off', 'done by', 'acknowledged by']) {
      const at = piece === lowered(piece) ? low.indexOf(piece, from) : text.indexOf(piece, from);
      expect(at, piece).toBeGreaterThanOrEqual(from);
      from = at + piece.length;
    }
    expect(text).toContain('Tyre punctured');
    expect(text).toContain('Fixed on site');
    expect(text).toContain('48,210 km');
    expect(text).toContain('60 Marine Drive');
    expect(text).toContain('30 Nov 2026');
    expect(low).not.toContain('no damage marked');
    expect(low).not.toContain('condition photos');
  });
});

describe('old two-section voucher closed on another voucher', () => {
  it('prints Closed on {VF-no} instead of Pending for the close part', async () => {
    const form = formFor('rental-st-passenger', { 'details.hirer': 'Tan Ah Kow', 'close.closedOn': 'VF-000200' }, ['open-hirer']);
    const pages = await extractPdfPages(await renderVoucherPdf(form, getVoucherTemplate(form.voucherType), async () => PNG_1PX));
    const text = pages.join(' ').replace(/\s+/g, ' ');
    expect(text).toContain('Closed on VF-000200');
    expect(text).not.toContain(norm(PENDING_STAGE_TEXT));
    expect(text).not.toContain(norm(CLOSE_ACK));
  });
});
